/**
 * Orbit backend — Bun HTTP API, SQLite storage, WebSocket realtime events
 * and WebRTC signaling (voice, video and screen sharing are peer-to-peer).
 */
import { Database } from 'bun:sqlite';
import type { ServerWebSocket } from 'bun';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { EMBEDDED } from './embedded';

// A compiled exe runs from Bun's virtual filesystem; keep data next to the user's profile.
const COMPILED = /[\\/]~BUN[\\/]/i.test(import.meta.dir) || import.meta.dir.includes('$bunfs') || /Orbit\.exe$/i.test(process.execPath);
const ROOT = COMPILED ? path.dirname(process.execPath) : path.resolve(import.meta.dir, '..');
const DATA_DIR =
  process.env.VOXA_DATA_DIR ?? process.env.ORBIT_DATA_DIR ??
  (COMPILED && process.platform === 'win32' && process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'Voxa')
    : path.join(ROOT, 'data'));
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
mkdirSync(UPLOADS_DIR, { recursive: true });

const db = new Database(process.env.ORBIT_DB ?? path.join(DATA_DIR, 'orbit.db'));
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  tag TEXT NOT NULL,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  avatar_url TEXT,
  bio TEXT NOT NULL DEFAULT '',
  accent TEXT NOT NULL DEFAULT '#ef4444',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS friendships (
  user1_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user2_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user1_id, user2_id)
);

CREATE TABLE IF NOT EXISTS friend_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  receiver_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  UNIQUE (sender_id, receiver_id)
);

CREATE TABLE IF NOT EXISTS servers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon_url TEXT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invite_code TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS server_members (
  server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (server_id, user_id)
);

CREATE TABLE IF NOT EXISTS channels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('text', 'voice')),
  topic TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS dm_channels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user1_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user2_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  UNIQUE (user1_id, user2_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel_id INTEGER REFERENCES channels(id) ON DELETE CASCADE,
  dm_id INTEGER REFERENCES dm_channels(id) ON DELETE CASCADE,
  author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  reply_to_id INTEGER REFERENCES messages(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  edited_at INTEGER,
  CHECK ((channel_id IS NOT NULL AND dm_id IS NULL) OR (channel_id IS NULL AND dm_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_messages_channel ON messages(channel_id, id);
CREATE INDEX IF NOT EXISTS idx_messages_dm ON messages(dm_id, id);

CREATE TABLE IF NOT EXISTS reactions (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);

CREATE TABLE IF NOT EXISTS server_emojis (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (server_id, name)
);
`);

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const ALLOWED_ORIGINS = new Set(
  (process.env.VOXA_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

function isAllowedOrigin(origin: string): boolean {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')) {
      return true;
    }
    if (parsed.protocol === 'https:' && (parsed.hostname === 'voxa-download.netlify.app' || parsed.hostname.endsWith('.github.io'))) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    Vary: 'Origin',
  };
  if (isAllowedOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  return headers;
}

function applySecurityHeaders(req: Request, response: Response): Response {
  const headers = corsHeaders(req);
  for (const [k, v] of Object.entries(headers)) response.headers.set(k, v);
  if (!response.headers.has('X-Frame-Options')) {
    response.headers.set('X-Frame-Options', 'DENY');
  }
  return response;
}

function isLocalDesktopRequest(req: Request): boolean {
  // Never allow desktop lifecycle endpoints on public/proxied servers (e.g., Fly.io / Docker).
  if (HOST === '0.0.0.0' || HOST === '::') return false;
  if (req.headers.get('x-forwarded-for') || req.headers.get('fly-client-ip') || req.headers.get('cf-connecting-ip')) {
    return false;
  }
  const hostHeader = (req.headers.get('host') ?? '').toLowerCase();
  const hostname = hostHeader.split(':')[0];
  if (hostname !== '127.0.0.1' && hostname !== 'localhost' && hostname !== '[::1]') {
    return false;
  }
  const origin = req.headers.get('origin');
  if (origin && !isAllowedOrigin(origin)) return false;
  return true;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff' },
  });
}

function one<T = any>(sql: string, ...params: any[]): T | null {
  return (db.query(sql).get(...params) as T | null) ?? null;
}

function all<T = any>(sql: string, ...params: any[]): T[] {
  return db.query(sql).all(...params) as T[];
}

function run(sql: string, ...params: any[]) {
  return db.query(sql).run(...params);
}

function now(): number {
  return Date.now();
}

function randomId(): string {
  return crypto.randomUUID();
}

async function readBody(req: Request): Promise<any> {
  const text = await req.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Geçersiz istek gövdesi.');
  }
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asId(value: unknown): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

function clampText(value: unknown, max: number): string {
  return asString(value).trim().slice(0, max);
}

// ---------------------------------------------------------------------------
// Users & auth
// ---------------------------------------------------------------------------

const SESSION_DAYS = 30;

function mapUser(row: any) {
  return {
    id: row.id as number,
    username: row.username as string,
    tag: row.tag as string,
    handle: row.username,
    displayName: row.display_name as string,
    avatarUrl: (row.avatar_url ?? null) as string | null,
    bio: row.bio as string,
    accent: row.accent as string,
    createdAt: row.created_at as number,
  };
}

type PublicUser = ReturnType<typeof mapUser>;

function userRow(id: number): any | null {
  return one('SELECT * FROM users WHERE id = ?', id);
}

function getUser(id: number): PublicUser | null {
  const row = userRow(id);
  return row ? mapUser(row) : null;
}

function publicUserWithPresence(id: number): (PublicUser & { online: boolean }) | null {
  const user = getUser(id);
  if (!user) return null;
  return { ...user, online: isOnlineUser(id) };
}

function authUserRow(req: Request): any | null {
  const header = req.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  return one(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token = ? AND s.expires_at > ?`,
    token,
    now(),
  );
}

function requireUser(req: Request): any {
  const user = authUserRow(req);
  if (!user) throw new HttpError(401, 'Oturumun sona erdi. Lütfen tekrar giriş yap.');
  return user;
}

function createSession(userId: number): string {
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(36))).toString('hex');
  run(
    'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    token,
    userId,
    now(),
    now() + SESSION_DAYS * 24 * 60 * 60 * 1000,
  );
  return token;
}

function uniqueTag(): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    const tag = String(Math.floor(1000 + Math.random() * 9000));
    if (!one('SELECT 1 AS ok FROM users WHERE tag = ?', tag)) return tag;
  }
  // Fallback: timestamp-based suffix keeps it unique even under collisions.
  return String(Date.now() % 10000).padStart(4, '0');
}

// ---------------------------------------------------------------------------
// Friends & DMs
// ---------------------------------------------------------------------------

function orderPair(a: number, b: number): [number, number] {
  return a < b ? [a, b] : [b, a];
}

function areFriends(a: number, b: number): boolean {
  const [u1, u2] = orderPair(a, b);
  return !!one('SELECT 1 AS ok FROM friendships WHERE user1_id = ? AND user2_id = ?', u1, u2);
}

function addFriendship(a: number, b: number) {
  const [u1, u2] = orderPair(a, b);
  run('INSERT OR IGNORE INTO friendships (user1_id, user2_id, created_at) VALUES (?, ?, ?)', u1, u2, now());
  run(
    'DELETE FROM friend_requests WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)',
    a,
    b,
    b,
    a,
  );
}

function getFriendIds(userId: number): number[] {
  const rows = all<{ friend_id: number }>(
    `SELECT CASE WHEN user1_id = ? THEN user2_id ELSE user1_id END AS friend_id
     FROM friendships WHERE user1_id = ? OR user2_id = ?`,
    userId,
    userId,
    userId,
  );
  return rows.map((r) => r.friend_id);
}

function dmParticipants(dmId: number): { user1_id: number; user2_id: number } | null {
  return one('SELECT user1_id, user2_id FROM dm_channels WHERE id = ?', dmId);
}

function isDmParticipant(dmId: number, userId: number): boolean {
  const dm = dmParticipants(dmId);
  return !!dm && (dm.user1_id === userId || dm.user2_id === userId);
}

function findOrCreateDm(a: number, b: number): number {
  const [u1, u2] = orderPair(a, b);
  const existing = one<{ id: number }>('SELECT id FROM dm_channels WHERE user1_id = ? AND user2_id = ?', u1, u2);
  if (existing) return existing.id;
  const result = run('INSERT INTO dm_channels (user1_id, user2_id, created_at) VALUES (?, ?, ?)', u1, u2, now());
  return Number(result.lastInsertRowid);
}

// ---------------------------------------------------------------------------
// Servers & channels
// ---------------------------------------------------------------------------

function memberRole(serverId: number, userId: number): 'owner' | 'admin' | 'member' | null {
  const row = one<{ role: string }>('SELECT role FROM server_members WHERE server_id = ? AND user_id = ?', serverId, userId);
  if (!row) return null;
  return row.role as 'owner' | 'admin' | 'member';
}

function requireMember(serverId: number, userId: number): 'owner' | 'admin' | 'member' {
  const role = memberRole(serverId, userId);
  if (!role) throw new HttpError(403, 'Bu sunucuya erişimin yok.');
  return role;
}

function requireManager(serverId: number, userId: number): 'owner' | 'admin' {
  const role = requireMember(serverId, userId);
  if (role === 'member') throw new HttpError(403, 'Bu işlem için yönetici olmalısın.');
  return role;
}

function getServerMemberIds(serverId: number): number[] {
  return all<{ user_id: number }>('SELECT user_id FROM server_members WHERE server_id = ?', serverId).map((r) => r.user_id);
}

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
function makeInviteCode(): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    for (let i = 0; i < 8; i++) code += INVITE_ALPHABET[Math.floor(Math.random() * INVITE_ALPHABET.length)];
    if (!one('SELECT 1 AS ok FROM servers WHERE invite_code = ?', code)) return code;
  }
  let code = '';
  for (let i = 0; i < 10; i++) code += INVITE_ALPHABET[Math.floor(Math.random() * INVITE_ALPHABET.length)];
  return code;
}

function normalizeChannelName(value: unknown): string {
  return asString(value)
    .trim()
    .replace(/^#+/, '')
    .toLocaleLowerCase('tr-TR')
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9çğıöşü_-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
}

function buildServerDetail(serverId: number, userId: number) {
  const server = one('SELECT * FROM servers WHERE id = ?', serverId);
  if (!server) throw new HttpError(404, 'Sunucu bulunamadı.');
  const role = requireMember(serverId, userId);
  const channels = all(
    'SELECT id, server_id AS serverId, name, type, topic, position FROM channels WHERE server_id = ? ORDER BY position ASC, id ASC',
    serverId,
  );
  const memberRows = all(
    `SELECT u.*, sm.role AS member_role, sm.joined_at AS joined_at
     FROM server_members sm JOIN users u ON u.id = sm.user_id
     WHERE sm.server_id = ?`,
    serverId,
  );
  const members = memberRows.map((row: any) => ({
    user: { ...mapUser(row), online: isOnlineUser(row.id) },
    role: row.member_role as 'owner' | 'admin' | 'member',
    joinedAt: row.joined_at as number,
  }));
  const emojis = all('SELECT id, server_id AS serverId, name, url FROM server_emojis WHERE server_id = ? ORDER BY id ASC', serverId);
  return {
    id: server.id as number,
    name: server.name as string,
    description: server.description as string,
    iconUrl: (server.icon_url ?? null) as string | null,
    ownerId: server.owner_id as number,
    inviteCode: server.invite_code as string,
    createdAt: server.created_at as number,
    role,
    channels: channels as Array<{ id: number; serverId: number; name: string; type: 'text' | 'voice'; topic: string; position: number }>,
    members,
    emojis: emojis as Array<{ id: number; serverId: number; name: string; url: string }>,
  };
}

function listServersForUser(userId: number) {
  const rows = all(
    `SELECT s.id, s.name, s.icon_url AS iconUrl, s.owner_id AS ownerId, s.invite_code AS inviteCode, sm.role,
            (SELECT COUNT(*) FROM server_members m WHERE m.server_id = s.id) AS memberCount
     FROM server_members sm JOIN servers s ON s.id = sm.server_id
     WHERE sm.user_id = ? ORDER BY sm.joined_at ASC`,
    userId,
  );
  return rows.map((r: any) => ({
    id: r.id as number,
    name: r.name as string,
    iconUrl: (r.iconUrl ?? null) as string | null,
    ownerId: r.ownerId as number,
    inviteCode: r.inviteCode as string,
    role: r.role as 'owner' | 'admin' | 'member',
    memberCount: r.memberCount as number,
  }));
}

function canAccessChannel(channelId: number, userId: number): { channel: any; role: 'owner' | 'admin' | 'member' } | null {
  const channel = one('SELECT * FROM channels WHERE id = ?', channelId);
  if (!channel) return null;
  const role = memberRole(channel.server_id, userId);
  if (!role) return null;
  return { channel, role };
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

function reactionSummary(messageId: number, viewerId: number) {
  const rows = all<{ emoji: string; count: number; me: number }>(
    `SELECT emoji, COUNT(*) AS count, MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS me
     FROM reactions WHERE message_id = ? GROUP BY emoji ORDER BY MIN(created_at) ASC`,
    viewerId,
    messageId,
  );
  return rows.map((r) => ({ emoji: r.emoji, count: r.count, me: !!r.me }));
}

function messageView(row: any, viewerId: number) {
  const author = getUser(row.author_id);
  if (!author) throw new HttpError(404, 'Mesaj yazarı bulunamadı.');
  let replyTo: any = null;
  if (row.reply_to_id) {
    const replied = one('SELECT * FROM messages WHERE id = ?', row.reply_to_id);
    const replyAuthor = replied ? getUser(replied.author_id) : null;
    if (replied && replyAuthor) {
      replyTo = {
        id: replied.id as number,
        content: (replied.content as string).slice(0, 160),
        author: {
          id: replyAuthor.id,
          displayName: replyAuthor.displayName,
          username: replyAuthor.username,
          avatarUrl: replyAuthor.avatarUrl,
        },
      };
    }
  }
  return {
    id: row.id as number,
    channelId: (row.channel_id ?? null) as number | null,
    dmId: (row.dm_id ?? null) as number | null,
    content: row.content as string,
    author,
    createdAt: row.created_at as number,
    editedAt: (row.edited_at ?? null) as number | null,
    replyTo,
    reactions: reactionSummary(row.id, viewerId),
  };
}

function messageScope(row: any): { scope: 'channel' | 'dm'; targetId: number } {
  if (row.channel_id) return { scope: 'channel', targetId: row.channel_id };
  return { scope: 'dm', targetId: row.dm_id };
}

function scopeRecipients(scope: 'channel' | 'dm', targetId: number): number[] {
  if (scope === 'channel') {
    const channel = one<{ server_id: number }>('SELECT server_id FROM channels WHERE id = ?', targetId);
    return channel ? getServerMemberIds(channel.server_id) : [];
  }
  const dm = dmParticipants(targetId);
  return dm ? [dm.user1_id, dm.user2_id] : [];
}

function messageRow(messageId: number): any | null {
  return one('SELECT * FROM messages WHERE id = ?', messageId);
}

function canAccessMessage(row: any, userId: number): { scope: 'channel' | 'dm'; targetId: number; role: 'owner' | 'admin' | 'member' | null } | null {
  if (row.channel_id) {
    const access = canAccessChannel(row.channel_id, userId);
    if (!access) return null;
    return { scope: 'channel', targetId: row.channel_id, role: access.role };
  }
  if (row.dm_id && isDmParticipant(row.dm_id, userId)) {
    return { scope: 'dm', targetId: row.dm_id, role: null };
  }
  return null;
}

/** Sends a personalized message event (reaction "me" flags depend on the viewer). */
function sendMessageEvent(type: 'message:new' | 'message:update', row: any, extra?: Record<string, unknown>) {
  const { scope, targetId } = messageScope(row);
  const recipients = scopeRecipients(scope, targetId);
  for (const uid of recipients) {
    notifyUsers([uid], { type, scope, targetId, message: messageView(row, uid), ...(extra ?? {}) });
  }
}

// ---------------------------------------------------------------------------
// Uploads
// ---------------------------------------------------------------------------

const IMAGE_DATA_URL = /^data:image\/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/;

function matchesImageMagicBytes(buffer: Buffer, ext: string): boolean {
  if (buffer.length < 12) return false;
  if (ext === 'png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (ext === 'jpg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (ext === 'gif') {
    const header = buffer.subarray(0, 6).toString('ascii');
    return header === 'GIF87a' || header === 'GIF89a';
  }
  if (ext === 'webp') {
    return buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  return false;
}

async function saveImageDataUrl(dataUrl: unknown): Promise<string> {
  if (typeof dataUrl !== 'string') throw new HttpError(400, 'Görsel verisi eksik.');
  const match = IMAGE_DATA_URL.exec(dataUrl);
  if (!match) throw new HttpError(400, 'Desteklenmeyen görsel formatı. PNG, JPG, WEBP veya GIF kullan.');
  let ext = match[1].toLowerCase();
  if (ext === 'jpeg') ext = 'jpg';
  const buffer = Buffer.from(match[2].replace(/\s/g, ''), 'base64');
  if (buffer.length === 0) throw new HttpError(400, 'Görsel boş.');
  if (buffer.length > 4 * 1024 * 1024) throw new HttpError(400, 'Görsel çok büyük. En fazla 4 MB olabilir.');
  if (!matchesImageMagicBytes(buffer, ext)) {
    throw new HttpError(400, 'Görsel içeriği geçersiz veya dosya uzantısıyla uyuşmuyor.');
  }
  const fileName = `${randomId()}.${ext}`;
  await Bun.write(path.join(UPLOADS_DIR, fileName), buffer);
  return `/uploads/${fileName}`;
}

function isUploadedUrl(value: unknown): value is string {
  return typeof value === 'string' && /^\/uploads\/[a-zA-Z0-9_-]+\.(png|jpg|webp|gif)$/.test(value);
}

// ---------------------------------------------------------------------------
// App state
// ---------------------------------------------------------------------------

function buildState(userId: number) {
  const user = getUser(userId);
  if (!user) throw new HttpError(401, 'Hesap bulunamadı.');

  const friendRows = all(
    `SELECT u.* FROM friendships f
     JOIN users u ON u.id = CASE WHEN f.user1_id = ? THEN f.user2_id ELSE f.user1_id END
     WHERE f.user1_id = ? OR f.user2_id = ?`,
    userId,
    userId,
    userId,
  );
  const friends = friendRows
    .map((row: any) => ({ ...mapUser(row), online: isOnlineUser(row.id) }))
    .sort((a: any, b: any) => Number(b.online) - Number(a.online) || a.displayName.localeCompare(b.displayName, 'tr'));

  const incomingRows = all(
    `SELECT fr.id AS request_id, fr.created_at AS request_created_at, u.*
     FROM friend_requests fr JOIN users u ON u.id = fr.sender_id
     WHERE fr.receiver_id = ? ORDER BY fr.created_at DESC`,
    userId,
  );
  const incoming = incomingRows.map((row: any) => ({
    id: row.request_id as number,
    user: { ...mapUser(row), online: isOnlineUser(row.id) },
    createdAt: row.request_created_at as number,
  }));

  const outgoingRows = all(
    `SELECT fr.id AS request_id, fr.created_at AS request_created_at, u.*
     FROM friend_requests fr JOIN users u ON u.id = fr.receiver_id
     WHERE fr.sender_id = ? ORDER BY fr.created_at DESC`,
    userId,
  );
  const outgoing = outgoingRows.map((row: any) => ({
    id: row.request_id as number,
    user: { ...mapUser(row), online: isOnlineUser(row.id) },
    createdAt: row.request_created_at as number,
  }));

  const dmRows = all(
    `SELECT d.id, d.user1_id, d.user2_id, d.created_at,
            CASE WHEN d.user1_id = ? THEN d.user2_id ELSE d.user1_id END AS other_id
     FROM dm_channels d WHERE d.user1_id = ? OR d.user2_id = ?`,
    userId,
    userId,
    userId,
  );
  const dms = dmRows
    .map((row: any) => {
      const other = publicUserWithPresence(row.other_id);
      if (!other) return null;
      const last = one(
        `SELECT m.content, m.created_at, m.author_id, u.display_name AS author_name
         FROM messages m JOIN users u ON u.id = m.author_id
         WHERE m.dm_id = ? ORDER BY m.id DESC LIMIT 1`,
        row.id,
      );
      return {
        id: row.id as number,
        user: other,
        createdAt: row.created_at as number,
        lastMessage: last
          ? {
              content: (last.content as string).replace(/\s+/g, ' ').slice(0, 120),
              createdAt: last.created_at as number,
              authorId: last.author_id as number,
              authorName: last.author_name as string,
            }
          : null,
      };
    })
    .filter(Boolean)
    .sort((a: any, b: any) => (b.lastMessage?.createdAt ?? b.createdAt) - (a.lastMessage?.createdAt ?? a.createdAt));

  return {
    user,
    friends,
    incoming,
    outgoing,
    dms,
    servers: listServersForUser(userId),
  };
}

function notifyFriendsRefresh(...userIds: number[]) {
  for (const id of new Set(userIds)) notifyUsers([id], { type: 'friends:refresh' });
}

function notifyServerRefresh(serverId: number) {
  notifyUsers(getServerMemberIds(serverId), { type: 'server:refresh', serverId });
}

// ---------------------------------------------------------------------------
// Realtime connections & calls
// ---------------------------------------------------------------------------

type WS = ServerWebSocket<{ userId: number }>;
type CallMedia = { cameraStreamId: string | null; screenStreamId: string | null };
type CallParticipant = { peerId: string; userId: number; ws: WS; media: CallMedia };

const socketsByUser = new Map<number, Set<WS>>();
const socketCalls = new Map<WS, Map<string, string>>(); // ws -> (room -> peerId)
const callRooms = new Map<string, Map<string, CallParticipant>>(); // room -> (peerId -> participant)

// Native voice rooms (Opus audio relayed over the WebSocket connection).
type VoiceRoomParticipant = {
  ws: WS;
  userId: number;
  muted: boolean;
  deafened: boolean;
  speaking: boolean;
  camera: boolean;
  screen: boolean;
  speakingTimer?: ReturnType<typeof setTimeout>;
};
const voiceRooms = new Map<number, Map<WS, VoiceRoomParticipant>>(); // channelId -> (ws -> participant)
const socketVoiceChannel = new Map<WS, number>(); // ws -> channelId

function isOnlineUser(userId: number): boolean {
  return (socketsByUser.get(userId)?.size ?? 0) > 0;
}

function notifyUsers(userIds: number[], payload: unknown) {
  const data = JSON.stringify(payload);
  for (const uid of new Set(userIds)) {
    const sockets = socketsByUser.get(uid);
    if (!sockets) continue;
    for (const ws of sockets) {
      if (ws.readyState === 1) {
        try {
          ws.send(data);
        } catch {
          // The close handler cleans up dead sockets.
        }
      }
    }
  }
}

function broadcastAll(payload: unknown, except?: WS) {
  const data = JSON.stringify(payload);
  for (const sockets of socketsByUser.values()) {
    for (const ws of sockets) {
      if (ws === except || ws.readyState !== 1) continue;
      try {
        ws.send(data);
      } catch {
        // ignore
      }
    }
  }
}

function parseRoom(room: string, userId: number): { channelId?: number; serverId?: number; dmId?: number } | null {
  const [kind, idText] = room.split(':');
  const id = asId(idText);
  if (!id) return null;
  if (kind === 'channel') {
    const access = canAccessChannel(id, userId);
    if (!access) return null;
    return { channelId: id, serverId: access.channel.server_id as number };
  }
  if (kind === 'dm') {
    if (!isDmParticipant(id, userId)) return null;
    return { dmId: id };
  }
  return null;
}

function minimalParticipants(roomMap: Map<string, CallParticipant>) {
  return [...roomMap.values()].map((p) => ({ peerId: p.peerId, userId: p.userId }));
}

function broadcastVoicePresence(room: string, roomMap?: Map<string, CallParticipant>) {
  const [kind, idText] = room.split(':');
  const id = asId(idText);
  if (!id) return;
  const participants = minimalParticipants(roomMap ?? new Map());
  if (kind === 'channel') {
    const channel = one<{ server_id: number }>('SELECT server_id FROM channels WHERE id = ?', id);
    if (!channel) return;
    notifyUsers(getServerMemberIds(channel.server_id), { type: 'voice:presence', room, channelId: id, participants });
  } else if (kind === 'dm') {
    const dm = dmParticipants(id);
    if (!dm) return;
    notifyUsers([dm.user1_id, dm.user2_id], { type: 'voice:presence', room, dmId: id, participants });
  }
}

function broadcastRoom(room: string, payload: unknown, exceptPeerId?: string) {
  const roomMap = callRooms.get(room);
  if (!roomMap) return;
  const data = JSON.stringify(payload);
  for (const participant of roomMap.values()) {
    if (participant.peerId === exceptPeerId) continue;
    if (participant.ws.readyState === 1) {
      try {
        participant.ws.send(data);
      } catch {
        // ignore
      }
    }
  }
}

function removeCallParticipant(room: string, peerId: string) {
  const roomMap = callRooms.get(room);
  if (!roomMap) return;
  const participant = roomMap.get(peerId);
  if (!participant) return;
  roomMap.delete(peerId);
  socketCalls.get(participant.ws)?.delete(room);
  if (roomMap.size === 0) callRooms.delete(room);
  broadcastRoom(room, { type: 'call:peer-left', room, peerId });
  broadcastVoicePresence(room, roomMap);
}

function forceEndRoom(room: string) {
  const roomMap = callRooms.get(room);
  if (!roomMap) return;
  for (const participant of [...roomMap.values()]) {
    socketCalls.get(participant.ws)?.delete(room);
    if (participant.ws.readyState === 1) {
      try {
        participant.ws.send(JSON.stringify({ type: 'call:ended', room }));
      } catch {
        // ignore
      }
    }
  }
  roomMap.clear();
  callRooms.delete(room);
  broadcastVoicePresence(room, roomMap);
}

function removeUserFromServerCalls(userId: number, serverId: number) {
  const channels = all<{ id: number }>('SELECT id FROM channels WHERE server_id = ?', serverId);
  for (const channel of channels) {
    const room = `channel:${channel.id}`;
    const roomMap = callRooms.get(room);
    if (!roomMap) continue;
    for (const participant of [...roomMap.values()]) {
      if (participant.userId === userId) removeCallParticipant(room, participant.peerId);
    }
  }
  removeUserFromServerVoice(userId, serverId);
}

// ---- Native voice rooms ----

function voiceRoomParticipants(channelId: number) {
  const room = voiceRooms.get(channelId);
  if (!room) return [];
  const byUser = new Map<number, any>();
  for (const p of room.values()) {
    const user = getUser(p.userId);
    if (!user) continue;
    const info = {
      userId: p.userId,
      user: { id: user.id, displayName: user.displayName, avatarUrl: user.avatarUrl, accent: user.accent },
      muted: p.muted,
      deafened: p.deafened,
      speaking: p.speaking,
      camera: p.camera,
      screen: p.screen,
    };
    const existing = byUser.get(p.userId);
    if (!existing) {
      byUser.set(p.userId, info);
    } else {
      existing.muted = existing.muted && info.muted;
      existing.deafened = existing.deafened && info.deafened;
      existing.speaking = existing.speaking || info.speaking;
      existing.camera = existing.camera || info.camera;
      existing.screen = existing.screen || info.screen;
    }
  }
  return [...byUser.values()].sort((a, b) => a.user.displayName.localeCompare(b.user.displayName, 'tr'));
}

function broadcastVoiceRoom(channelId: number) {
  const channel = one<{ server_id: number }>('SELECT server_id FROM channels WHERE id = ?', channelId);
  if (!channel) return;
  notifyUsers(getServerMemberIds(channel.server_id), {
    type: 'voice:room:update',
    channelId,
    participants: voiceRoomParticipants(channelId),
  });
}

function leaveVoiceRoom(ws: WS, notify = true) {
  const channelId = socketVoiceChannel.get(ws);
  if (!channelId) return;
  socketVoiceChannel.delete(ws);
  const room = voiceRooms.get(channelId);
  const p = room?.get(ws);
  if (p?.speakingTimer) clearTimeout(p.speakingTimer);
  if (room) {
    room.delete(ws);
    if (room.size === 0) voiceRooms.delete(channelId);
  }
  if (notify) broadcastVoiceRoom(channelId);
}

function joinVoiceRoom(ws: WS, msg: any) {
  const userId = ws.data.userId;
  const channelId = asId(msg.channelId);
  if (!channelId) return;
  const access = canAccessChannel(channelId, userId);
  if (!access || access.channel.type !== 'voice') return;
  leaveVoiceRoom(ws);
  const deafened = !!msg.deafened;
  const muted = !!msg.muted || deafened;
  let room = voiceRooms.get(channelId);
  if (!room) {
    room = new Map();
    voiceRooms.set(channelId, room);
  }
  room.set(ws, { ws, userId, muted, deafened, speaking: false, camera: false, screen: false });
  socketVoiceChannel.set(ws, channelId);
  if (ws.readyState === 1) {
    try {
      ws.send(JSON.stringify({ type: 'voice:room:joined', channelId, muted, deafened }));
    } catch {
      // ignore
    }
  }
  broadcastVoiceRoom(channelId);
}

function handleVoiceState(ws: WS, msg: any) {
  const channelId = socketVoiceChannel.get(ws);
  if (!channelId) return;
  const p = voiceRooms.get(channelId)?.get(ws);
  if (!p) return;
  p.deafened = !!msg.deafened;
  p.muted = !!msg.muted || p.deafened;
  p.camera = !!msg.camera;
  p.screen = !!msg.screen;
  broadcastVoiceRoom(channelId);
}

// Binary frames from clients: [1 byte kind][payload].
// kind 0 = Opus audio, 1 = camera JPEG, 2 = screen JPEG.
// Relayed to other room members as [4 byte LE userId][kind][payload].
function handleVoiceAudio(ws: WS, data: Uint8Array) {
  const channelId = socketVoiceChannel.get(ws);
  if (!channelId) return;
  const room = voiceRooms.get(channelId);
  const sender = room?.get(ws);
  if (!room || !sender) return;
  if (data.length < 2) return;
  const kind = data[0];
  const payload = data.subarray(1);

  if (kind === 0) {
    if (sender.muted) return;
    if (payload.length === 0 || payload.length > 600) return;
    if (!sender.speaking) {
      sender.speaking = true;
      broadcastVoiceRoom(channelId);
    }
    if (sender.speakingTimer) clearTimeout(sender.speakingTimer);
    sender.speakingTimer = setTimeout(() => {
      sender.speaking = false;
      if (voiceRooms.get(channelId)?.get(ws) === sender) broadcastVoiceRoom(channelId);
    }, 250);
    const packed = new Uint8Array(5 + payload.length);
    new DataView(packed.buffer).setUint32(0, sender.userId, true);
    packed[4] = 0;
    packed.set(payload, 5);
    for (const target of room.values()) {
      if (target.ws === ws || target.deafened) continue;
      if (target.ws.readyState !== 1) continue;
      try {
        target.ws.send(packed);
      } catch {
        // ignore
      }
    }
    return;
  }

  if (kind === 1 || kind === 2) {
    if (payload.length === 0 || payload.length > 8 * 1024 * 1024) return;
    if (kind === 1 ? !sender.camera : !sender.screen) return;
    const packed = new Uint8Array(5 + payload.length);
    new DataView(packed.buffer).setUint32(0, sender.userId, true);
    packed[4] = kind;
    packed.set(payload, 5);
    for (const target of room.values()) {
      if (target.ws === ws || target.ws.readyState !== 1) continue;
      try {
        target.ws.send(packed);
      } catch {
        // ignore
      }
    }
  }
}

function forceEndVoiceChannel(channelId: number) {
  const room = voiceRooms.get(channelId);
  if (!room) return;
  for (const p of [...room.values()]) {
    if (p.speakingTimer) clearTimeout(p.speakingTimer);
    socketVoiceChannel.delete(p.ws);
    if (p.ws.readyState === 1) {
      try {
        p.ws.send(JSON.stringify({ type: 'voice:room:closed', channelId }));
      } catch {
        // ignore
      }
    }
  }
  voiceRooms.delete(channelId);
  broadcastVoiceRoom(channelId);
}

function removeUserFromServerVoice(userId: number, serverId: number) {
  const sockets = socketsByUser.get(userId);
  if (!sockets) return;
  for (const ws of [...sockets]) {
    const channelId = socketVoiceChannel.get(ws);
    if (!channelId) continue;
    const channel = one<{ server_id: number }>('SELECT server_id FROM channels WHERE id = ?', channelId);
    if (channel && channel.server_id === serverId) leaveVoiceRoom(ws);
  }
}

function sendVoiceRoomsSnapshot(ws: WS) {
  const userId = ws.data.userId;
  const rooms: any[] = [];
  for (const [channelId, room] of voiceRooms) {
    if (room.size === 0) continue;
    if (!canAccessChannel(channelId, userId)) continue;
    rooms.push({ channelId, participants: voiceRoomParticipants(channelId) });
  }
  if (rooms.length === 0) return;
  try {
    ws.send(JSON.stringify({ type: 'voice:room:snapshot', rooms }));
  } catch {
    // ignore
  }
}

function handleCallJoin(ws: WS, msg: any) {
  const userId = ws.data.userId;
  const room = asString(msg.room);
  if (!room || room.length > 64) return;
  const access = parseRoom(room, userId);
  if (!access) return;

  // Leave any previous room this socket was in (one call per tab).
  const existing = socketCalls.get(ws);
  if (existing) {
    for (const [oldRoom, oldPeerId] of [...existing.entries()]) {
      if (oldRoom !== room) removeCallParticipant(oldRoom, oldPeerId);
    }
  }

  let roomMap = callRooms.get(room);
  if (!roomMap) {
    roomMap = new Map();
    callRooms.set(room, roomMap);
  }
  // Replace a previous connection of this socket in the same room.
  const previousPeer = existing?.get(room);
  if (previousPeer) {
    roomMap.delete(previousPeer);
  }

  const peerId = randomId();
  const participant: CallParticipant = {
    peerId,
    userId,
    ws,
    media: { cameraStreamId: null, screenStreamId: null },
  };
  roomMap.set(peerId, participant);
  if (!socketCalls.has(ws)) socketCalls.set(ws, new Map());
  socketCalls.get(ws)!.set(room, peerId);

  ws.send(
    JSON.stringify({
      type: 'call:state',
      room,
      selfPeerId: peerId,
      participants: [...roomMap.values()].map((p) => ({ peerId: p.peerId, userId: p.userId, media: p.media })),
    }),
  );
  broadcastRoom(room, { type: 'call:peer-joined', room, peer: { peerId, userId } }, peerId);
  broadcastVoicePresence(room, roomMap);
}

function handleCallMedia(ws: WS, msg: any) {
  const room = asString(msg.room);
  const peerId = socketCalls.get(ws)?.get(room);
  const roomMap = callRooms.get(room);
  if (!peerId || !roomMap) return;
  const participant = roomMap.get(peerId);
  if (!participant) return;
  const media: CallMedia = {
    cameraStreamId: typeof msg.cameraStreamId === 'string' ? msg.cameraStreamId.slice(0, 100) : null,
    screenStreamId: typeof msg.screenStreamId === 'string' ? msg.screenStreamId.slice(0, 100) : null,
  };
  participant.media = media;
  broadcastRoom(room, { type: 'call:media', room, peerId, media }, peerId);
}

function handleCallLeave(ws: WS, msg: any) {
  const room = asString(msg.room);
  const peerId = socketCalls.get(ws)?.get(room);
  if (peerId) removeCallParticipant(room, peerId);
}

function handleCallSignal(ws: WS, msg: any) {
  const room = asString(msg.room);
  const fromPeerId = socketCalls.get(ws)?.get(room);
  const toPeerId = asString(msg.to);
  const roomMap = callRooms.get(room);
  if (!fromPeerId || !toPeerId || !roomMap) return;
  const target = roomMap.get(toPeerId);
  if (!target || target.ws.readyState !== 1) return;
  try {
    const payload = JSON.stringify({ type: 'call:signal', room, from: fromPeerId, data: msg.data });
    if (payload.length > 32_768) return;
    target.ws.send(payload);
  } catch {
    // ignore
  }
}

function typingRecipients(scope: string, targetId: number, userId: number): number[] | null {
  if (scope === 'channel' && canAccessChannel(targetId, userId)) {
    const channel = one<{ server_id: number }>('SELECT server_id FROM channels WHERE id = ?', targetId);
    return channel ? getServerMemberIds(channel.server_id) : null;
  }
  if (scope === 'dm' && isDmParticipant(targetId, userId)) {
    return scopeRecipients('dm', targetId);
  }
  return null;
}

function handleTyping(ws: WS, msg: any) {
  const userId = ws.data.userId;
  const scope = msg.scope === 'dm' ? 'dm' : 'channel';
  const targetId = asId(msg.targetId);
  if (!targetId) return;
  const recipients = typingRecipients(scope, targetId, userId);
  if (!recipients) return;
  const user = getUser(userId);
  if (!user) return;
  notifyUsers(recipients, {
    type: 'typing',
    scope,
    targetId,
    userId,
    user: { id: user.id, username: user.username, displayName: user.displayName, avatarUrl: user.avatarUrl },
  });
}

function sendVoiceSnapshot(ws: WS) {
  const userId = ws.data.userId;
  const rooms: any[] = [];
  for (const [room, roomMap] of callRooms) {
    if (roomMap.size === 0) continue;
    const info = parseRoom(room, userId);
    if (!info) continue;
    const participants = minimalParticipants(roomMap);
    if (info.channelId) rooms.push({ room, channelId: info.channelId, participants });
    else if (info.dmId) rooms.push({ room, dmId: info.dmId, participants });
  }
  ws.send(JSON.stringify({ type: 'voice:snapshot', rooms }));
}

function handleSocketMessage(ws: WS, raw: string | Buffer) {
  let msg: any;
  try {
    msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
  } catch {
    return;
  }
  if (!msg || typeof msg !== 'object') return;
  switch (msg.type) {
    case 'ping':
      ws.send(JSON.stringify({ type: 'pong' }));
      break;
    case 'typing':
      handleTyping(ws, msg);
      break;
    case 'call:join':
      handleCallJoin(ws, msg);
      break;
    case 'call:leave':
      handleCallLeave(ws, msg);
      break;
    case 'call:signal':
      handleCallSignal(ws, msg);
      break;
    case 'call:media':
      handleCallMedia(ws, msg);
      break;
    case 'voice:room:join':
      joinVoiceRoom(ws, msg);
      break;
    case 'voice:room:leave':
      leaveVoiceRoom(ws);
      break;
    case 'voice:state':
      handleVoiceState(ws, msg);
      break;
    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// HTTP route handlers
// ---------------------------------------------------------------------------

function validateUsername(value: unknown): string {
  const username = asString(value).trim().toLocaleLowerCase('en-US');
  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    throw new HttpError(400, 'Kullanıcı adı 3-20 karakter olmalı. Sadece küçük harf, rakam ve alt çizgi kullan.');
  }
  return username;
}

function validateDisplayName(value: unknown): string {
  const name = asString(value).trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 32) throw new HttpError(400, 'Görünen ad 2-32 karakter olmalı.');
  return name;
}

function validatePassword(value: unknown): string {
  const password = asString(value);
  if (password.length < 6) throw new HttpError(400, 'Şifre en az 6 karakter olmalı.');
  if (password.length > 100) throw new HttpError(400, 'Şifre çok uzun.');
  return password;
}

function validateContent(value: unknown): string {
  const content = asString(value).replace(/\r\n/g, '\n').trim();
  if (!content) throw new HttpError(400, 'Mesaj boş olamaz.');
  if (content.length > 4000) throw new HttpError(400, 'Mesaj en fazla 4000 karakter olabilir.');
  return content;
}

async function handleRegister(req: Request) {
  const body = await readBody(req);
  const username = validateUsername(body.username);
  const displayName = validateDisplayName(body.displayName);
  const password = validatePassword(body.password);
  if (one('SELECT 1 AS ok FROM users WHERE username = ?', username)) {
    throw new HttpError(409, 'Bu kullanıcı adı zaten alınmış.');
  }
  const passwordHash = await Bun.password.hash(password);
  let userId: number;
  try {
    const result = run(
      'INSERT INTO users (username, tag, display_name, password_hash, accent, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      username,
      '',
      displayName,
      passwordHash,
      '#ef4444',
      now(),
    );
    userId = Number(result.lastInsertRowid);
  } catch {
    throw new HttpError(409, 'Bu kullanıcı adı zaten alınmış.');
  }
  const token = createSession(userId);
  return json({ token, user: getUser(userId) }, 201);
}

async function handleLogin(req: Request) {
  const body = await readBody(req);
  const username = asString(body.username).trim().toLocaleLowerCase('en-US');
  const password = asString(body.password);
  const row = one('SELECT * FROM users WHERE username = ?', username);
  if (!row) throw new HttpError(401, 'Kullanıcı adı veya şifre hatalı.');
  const ok = await Bun.password.verify(password, row.password_hash);
  if (!ok) throw new HttpError(401, 'Kullanıcı adı veya şifre hatalı.');
  const token = createSession(row.id);
  return json({ token, user: mapUser(row) });
}

async function handleApi(req: Request, url: URL): Promise<Response> {
  const method = req.method.toUpperCase();
  const segments = url.pathname
    .replace(/^\/api\/?/, '')
    .split('/')
    .filter(Boolean)
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });
  const [a, b, c, d] = segments;

  // ---- Desktop window lifecycle (tray / keep running in background) ----
  // Strictly limited to local loopback desktop instances.
  if (a === 'shutdown' && !b && method === 'POST') {
    if (!isLocalDesktopRequest(req)) throw new HttpError(403, 'Bu işlem yalnızca yerel masaüstü uygulamasında kullanılabilir.');
    shutdownServer();
    return json({ ok: true });
  }
  if (a === 'window-closed' && method === 'POST') {
    if (!isLocalDesktopRequest(req)) throw new HttpError(403, 'Bu işlem yalnızca yerel masaüstü uygulamasında kullanılabilir.');
    const keep = url.searchParams.get('keep') !== '0';
    if (keep) ensureTray(true);
    else scheduleShutdown();
    return json({ ok: true });
  }
  if (a === 'window-open' && method === 'POST') {
    if (!isLocalDesktopRequest(req)) throw new HttpError(403, 'Bu işlem yalnızca yerel masaüstü uygulamasında kullanılabilir.');
    cancelScheduledShutdown();
    return json({ ok: true });
  }

  // ---- Auth ----
  if (a === 'auth') {
    if (b === 'register' && method === 'POST') return handleRegister(req);
    if (b === 'login' && method === 'POST') return handleLogin(req);
    if (b === 'logout' && method === 'POST') {
      const header = req.headers.get('authorization') ?? '';
      const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
      if (token) run('DELETE FROM sessions WHERE token = ?', token);
      return json({ ok: true });
    }
    if (b === 'shutdown' && method === 'POST') {
      if (!isLocalDesktopRequest(req)) throw new HttpError(403, 'Bu işlem yalnızca yerel masaüstü uygulamasında kullanılabilir.');
      shutdownServer();
      return json({ ok: true });
    }
    throw new HttpError(404, 'İşlem bulunamadı.');
  }

  const meRow = requireUser(req);
  const meId = meRow.id as number;

  // ---- Account ----
  if (a === 'state' && !b && method === 'GET') {
    return json(buildState(meId));
  }

  if (a === 'me' && !b) {
    if (method === 'GET') return json({ user: getUser(meId) });
    if (method === 'PATCH') {
      const body = await readBody(req);
      const updates: string[] = [];
      const values: any[] = [];
      if (body.displayName !== undefined) {
        updates.push('display_name = ?');
        values.push(validateDisplayName(body.displayName));
      }
      if (body.bio !== undefined) {
        updates.push('bio = ?');
        values.push(asString(body.bio).trim().slice(0, 160));
      }
      if (body.accent !== undefined) {
        const accent = asString(body.accent);
        if (!/^#[0-9a-fA-F]{6}$/.test(accent)) throw new HttpError(400, 'Geçersiz renk.');
        updates.push('accent = ?');
        values.push(accent.toLowerCase());
      }
      if (body.avatarUrl !== undefined) {
        if (body.avatarUrl !== null && !isUploadedUrl(body.avatarUrl)) throw new HttpError(400, 'Geçersiz profil fotoğrafı.');
        updates.push('avatar_url = ?');
        values.push(body.avatarUrl);
      }
      if (updates.length === 0) return json({ user: getUser(meId) });
      run(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, ...values, meId);
      const user = getUser(meId)!;
      broadcastAll({ type: 'user:update', user });
      return json({ user });
    }
  }

  if (a === 'upload' && !b && method === 'POST') {
    const body = await readBody(req);
    const fileUrl = await saveImageDataUrl(body.dataUrl);
    return json({ url: fileUrl });
  }

  // ---- Users ----
  if (a === 'users' && b === 'search' && method === 'GET') {
    const q = asString(url.searchParams.get('q')).trim().slice(0, 32);
    if (!q) return json({ users: [] });
    const like = `%${q.replace(/[%_]/g, (m) => `\\${m}`)}%`;
    const rows = all(
      `SELECT * FROM users
       WHERE id != ? AND (username LIKE ? ESCAPE '\\' OR display_name LIKE ? ESCAPE '\\')
       ORDER BY CASE WHEN username = ? THEN 0 ELSE 1 END, display_name COLLATE NOCASE ASC
       LIMIT 8`,
      meId,
      like,
      like,
      q.toLocaleLowerCase('en-US'),
    );
    const users = rows.map((row: any) => {
      let relation: 'friend' | 'incoming' | 'outgoing' | 'none' = 'none';
      if (areFriends(meId, row.id)) relation = 'friend';
      else if (one('SELECT 1 AS ok FROM friend_requests WHERE sender_id = ? AND receiver_id = ?', row.id, meId)) relation = 'incoming';
      else if (one('SELECT 1 AS ok FROM friend_requests WHERE sender_id = ? AND receiver_id = ?', meId, row.id)) relation = 'outgoing';
      return { ...mapUser(row), online: isOnlineUser(row.id), relation };
    });
    return json({ users });
  }

  // ---- Friends ----
  if (a === 'friends') {
    if (b === 'request' && method === 'POST') {
      const body = await readBody(req);
      const raw = asString(body.handle).trim().replace(/^@/, '');
      const username = raw.trim().toLocaleLowerCase('en-US');
      if (!username) throw new HttpError(400, 'Kullanıcı adı yaz.');
      const target = one('SELECT * FROM users WHERE username = ?', username);
      if (!target) throw new HttpError(404, 'Bu kullanıcı adıyla bir hesap bulunamadı.');
      if (target.id === meId) throw new HttpError(400, 'Kendine arkadaşlık isteği gönderemezsin.');
      if (areFriends(meId, target.id)) throw new HttpError(409, 'Bu kişi zaten arkadaşın.');

      const incomingRequest = one<{ id: number }>(
        'SELECT id FROM friend_requests WHERE sender_id = ? AND receiver_id = ?',
        target.id,
        meId,
      );
      if (incomingRequest) {
        addFriendship(meId, target.id);
        notifyFriendsRefresh(meId, target.id);
        return json({ status: 'accepted', user: publicUserWithPresence(target.id) });
      }
      const outgoingRequest = one('SELECT id FROM friend_requests WHERE sender_id = ? AND receiver_id = ?', meId, target.id);
      if (outgoingRequest) throw new HttpError(409, 'Bu kişiye zaten arkadaşlık isteği gönderdin.');

      run('INSERT INTO friend_requests (sender_id, receiver_id, created_at) VALUES (?, ?, ?)', meId, target.id, now());
      notifyFriendsRefresh(meId, target.id);
      return json({ status: 'pending', user: publicUserWithPresence(target.id) }, 201);
    }

    if (b === 'respond' && method === 'POST') {
      const body = await readBody(req);
      const requestId = asId(body.requestId);
      const request = one('SELECT * FROM friend_requests WHERE id = ? AND receiver_id = ?', requestId, meId);
      if (!request) throw new HttpError(404, 'Arkadaşlık isteği bulunamadı.');
      if (body.accept === true) {
        addFriendship(meId, request.sender_id);
        notifyFriendsRefresh(meId, request.sender_id);
        return json({ ok: true, status: 'accepted' });
      }
      run('DELETE FROM friend_requests WHERE id = ?', requestId);
      notifyFriendsRefresh(meId, request.sender_id);
      return json({ ok: true, status: 'declined' });
    }

    if (b === 'requests' && c && method === 'DELETE') {
      const requestId = asId(c);
      const request = one('SELECT * FROM friend_requests WHERE id = ? AND sender_id = ?', requestId, meId);
      if (!request) throw new HttpError(404, 'İstek bulunamadı.');
      run('DELETE FROM friend_requests WHERE id = ?', requestId);
      notifyFriendsRefresh(meId, request.receiver_id);
      return json({ ok: true });
    }

    if (b && !c && method === 'DELETE') {
      const otherId = asId(b);
      const [u1, u2] = orderPair(meId, otherId);
      run('DELETE FROM friendships WHERE user1_id = ? AND user2_id = ?', u1, u2);
      notifyFriendsRefresh(meId, otherId);
      return json({ ok: true });
    }
  }

  // ---- DMs ----
  if (a === 'dms') {
    if (!b && method === 'POST') {
      const body = await readBody(req);
      const otherId = asId(body.userId);
      if (!otherId || otherId === meId) throw new HttpError(400, 'Geçersiz kullanıcı.');
      const other = getUser(otherId);
      if (!other) throw new HttpError(404, 'Kullanıcı bulunamadı.');
      const existing = one<{ id: number }>(
        'SELECT id FROM dm_channels WHERE (user1_id = ? AND user2_id = ?) OR (user1_id = ? AND user2_id = ?)',
        meId,
        otherId,
        otherId,
        meId,
      );
      if (!existing && !areFriends(meId, otherId)) {
        throw new HttpError(403, 'Mesaj başlatmak için önce arkadaş olmalısınız.');
      }
      const dmId = existing?.id ?? findOrCreateDm(meId, otherId);
      if (!existing) notifyFriendsRefresh(meId, otherId);
      return json({ id: dmId }, existing ? 200 : 201);
    }

    if (b && c === 'messages') {
      const dmId = asId(b);
      if (!isDmParticipant(dmId, meId)) throw new HttpError(403, 'Bu sohbete erişimin yok.');
      if (method === 'GET') {
        const before = asId(url.searchParams.get('before'));
        const limit = Math.min(Math.max(asId(url.searchParams.get('limit')) || 50, 1), 100);
        const rows = before
          ? all('SELECT * FROM messages WHERE dm_id = ? AND id < ? ORDER BY id DESC LIMIT ?', dmId, before, limit)
          : all('SELECT * FROM messages WHERE dm_id = ? ORDER BY id DESC LIMIT ?', dmId, limit);
        return json({ messages: rows.reverse().map((row: any) => messageView(row, meId)) });
      }
      if (method === 'POST') {
        const body = await readBody(req);
        const content = validateContent(body.content);
        const replyToId = resolveReply(body.replyToId, null, dmId);
        const result = run(
          'INSERT INTO messages (dm_id, author_id, content, reply_to_id, created_at) VALUES (?, ?, ?, ?, ?)',
          dmId,
          meId,
          content,
          replyToId,
          now(),
        );
        const row = messageRow(Number(result.lastInsertRowid))!;
        const dm = dmParticipants(dmId)!;
        sendMessageEvent('message:new', row, {
          dm: { id: dmId, user1Id: dm.user1_id, user2Id: dm.user2_id },
        });
        return json({ message: messageView(row, meId) }, 201);
      }
    }
  }

  // ---- Channel messages ----
  if (a === 'channels' && b && c === 'messages') {
    const channelId = asId(b);
    if (method === 'GET') {
      if (!canAccessChannel(channelId, meId)) throw new HttpError(403, 'Bu kanala erişimin yok.');
      const before = asId(url.searchParams.get('before'));
      const limit = Math.min(Math.max(asId(url.searchParams.get('limit')) || 50, 1), 100);
      const rows = before
        ? all('SELECT * FROM messages WHERE channel_id = ? AND id < ? ORDER BY id DESC LIMIT ?', channelId, before, limit)
        : all('SELECT * FROM messages WHERE channel_id = ? ORDER BY id DESC LIMIT ?', channelId, limit);
      return json({ messages: rows.reverse().map((row: any) => messageView(row, meId)) });
    }
    if (method === 'POST') {
      if (!canAccessChannel(channelId, meId)) throw new HttpError(403, 'Bu kanala erişimin yok.');
      const body = await readBody(req);
      const content = validateContent(body.content);
      const replyToId = resolveReply(body.replyToId, channelId, null);
      const result = run(
        'INSERT INTO messages (channel_id, author_id, content, reply_to_id, created_at) VALUES (?, ?, ?, ?, ?)',
        channelId,
        meId,
        content,
        replyToId,
        now(),
      );
      const row = messageRow(Number(result.lastInsertRowid))!;
      sendMessageEvent('message:new', row);
      return json({ message: messageView(row, meId) }, 201);
    }
  }

  if (a === 'messages' && b) {
    const messageId = asId(b);
    const row = messageRow(messageId);
    if (!row) throw new HttpError(404, 'Mesaj bulunamadı.');
    const access = canAccessMessage(row, meId);
    if (!access) throw new HttpError(403, 'Bu mesaja erişimin yok.');

    if (method === 'PATCH' && !c) {
      if (row.author_id !== meId) throw new HttpError(403, 'Sadece kendi mesajlarını düzenleyebilirsin.');
      const body = await readBody(req);
      const content = validateContent(body.content);
      run('UPDATE messages SET content = ?, edited_at = ? WHERE id = ?', content, now(), messageId);
      const updated = messageRow(messageId)!;
      sendMessageEvent('message:update', updated);
      return json({ message: messageView(updated, meId) });
    }

    if (method === 'DELETE' && !c) {
      const isAuthor = row.author_id === meId;
      const isChannelModerator = access.scope === 'channel' && (access.role === 'owner' || access.role === 'admin');
      if (!isAuthor && !isChannelModerator) throw new HttpError(403, 'Bu mesajı silme yetkin yok.');
      run('DELETE FROM messages WHERE id = ?', messageId);
      notifyUsers(scopeRecipients(access.scope, access.targetId), {
        type: 'message:delete',
        scope: access.scope,
        targetId: access.targetId,
        messageId,
      });
      return json({ ok: true });
    }

    if (c === 'reactions' && method === 'POST') {
      const body = await readBody(req);
      const emoji = asString(body.emoji).trim();
      if (!emoji || emoji.length > 32) throw new HttpError(400, 'Geçersiz emoji.');
      const existing = one('SELECT 1 AS ok FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = ?', messageId, meId, emoji);
      if (existing) {
        run('DELETE FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = ?', messageId, meId, emoji);
      } else {
        run('INSERT INTO reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)', messageId, meId, emoji, now());
      }
      const updated = messageRow(messageId)!;
      sendMessageEvent('message:update', updated);
      return json({ message: messageView(updated, meId) });
    }
  }

  // ---- Servers ----
  if (a === 'servers') {
    if (!b && method === 'POST') {
      const body = await readBody(req);
      const name = asString(body.name).trim().replace(/\s+/g, ' ');
      if (name.length < 2 || name.length > 48) throw new HttpError(400, 'Sunucu adı 2-48 karakter olmalı.');
      if (body.iconUrl !== undefined && body.iconUrl !== null && !isUploadedUrl(body.iconUrl)) {
        throw new HttpError(400, 'Geçersiz sunucu simgesi.');
      }
      const timestamp = now();
      const result = run(
        'INSERT INTO servers (name, icon_url, owner_id, invite_code, created_at) VALUES (?, ?, ?, ?, ?)',
        name,
        body.iconUrl ?? null,
        meId,
        makeInviteCode(),
        timestamp,
      );
      const serverId = Number(result.lastInsertRowid);
      run('INSERT INTO server_members (server_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)', serverId, meId, 'owner', timestamp);
      const defaultChannels: Array<[string, 'text' | 'voice', string, number]> = [
        ['genel', 'text', 'Sunucunun ana sohbet alanı', 0],
        ['duyurular', 'text', 'Önemli paylaşımlar ve haberler', 1],
        ['Genel Ses', 'voice', '', 2],
        ['Oyun Odası', 'voice', '', 3],
      ];
      for (const [channelName, type, topic, position] of defaultChannels) {
        run(
          'INSERT INTO channels (server_id, name, type, topic, position, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          serverId,
          channelName,
          type,
          topic,
          position,
          timestamp,
        );
      }
      notifyFriendsRefresh(meId);
      return json({ server: buildServerDetail(serverId, meId) }, 201);
    }

    if (b === 'join' && method === 'POST') {
      const body = await readBody(req);
      let code = asString(body.code).trim().replace(/^.*\//, '');
      const hashIndex = code.indexOf('?');
      if (hashIndex >= 0) code = code.slice(0, hashIndex);
      code = code.toUpperCase();
      if (!/^[A-Z0-9]{4,12}$/.test(code)) throw new HttpError(400, 'Geçersiz davet kodu.');
      const server = one('SELECT * FROM servers WHERE invite_code = ?', code);
      if (!server) throw new HttpError(404, 'Bu davet kodu geçerli değil.');
      const already = memberRole(server.id, meId);
      if (!already) {
        run('INSERT INTO server_members (server_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)', server.id, meId, 'member', now());
        notifyServerRefresh(server.id);
      }
      return json({ serverId: server.id as number, alreadyMember: !!already });
    }

    if (b === 'join' || !b) {
      throw new HttpError(404, 'İşlem bulunamadı.');
    }

    const serverId = asId(b);
    const server = one('SELECT * FROM servers WHERE id = ?', serverId);
    if (!server) throw new HttpError(404, 'Sunucu bulunamadı.');

    if (!c && method === 'GET') {
      return json(buildServerDetail(serverId, meId));
    }

    if (!c && method === 'PATCH') {
      requireManager(serverId, meId);
      const body = await readBody(req);
      const updates: string[] = [];
      const values: any[] = [];
      if (body.name !== undefined) {
        const name = asString(body.name).trim().replace(/\s+/g, ' ');
        if (name.length < 2 || name.length > 48) throw new HttpError(400, 'Sunucu adı 2-48 karakter olmalı.');
        updates.push('name = ?');
        values.push(name);
      }
      if (body.iconUrl !== undefined) {
        if (body.iconUrl !== null && !isUploadedUrl(body.iconUrl)) throw new HttpError(400, 'Geçersiz sunucu simgesi.');
        updates.push('icon_url = ?');
        values.push(body.iconUrl);
      }
      if (body.description !== undefined) {
        updates.push('description = ?');
        values.push(asString(body.description).trim().slice(0, 160));
      }
      if (updates.length > 0) {
        run(`UPDATE servers SET ${updates.join(', ')} WHERE id = ?`, ...values, serverId);
        notifyServerRefresh(serverId);
      }
      return json({ server: buildServerDetail(serverId, meId) });
    }

    if (!c && method === 'DELETE') {
      requireManager(serverId, meId);
      if (server.owner_id !== meId) throw new HttpError(403, 'Sunucuyu sadece kurucusu silebilir.');
      const memberIds = getServerMemberIds(serverId);
      const channelRows = all<{ id: number }>('SELECT id FROM channels WHERE server_id = ?', serverId);
      for (const ch of channelRows) {
        forceEndRoom(`channel:${ch.id}`);
        forceEndVoiceChannel(ch.id);
      }
      run('DELETE FROM servers WHERE id = ?', serverId);
      for (const uid of memberIds) {
        notifyUsers([uid], { type: 'server:removed', serverId, reason: 'deleted' });
        notifyUsers([uid], { type: 'friends:refresh' });
      }
      return json({ ok: true });
    }

    if (c === 'leave' && method === 'POST') {
      const role = requireMember(serverId, meId);
      if (role === 'owner') throw new HttpError(400, 'Kurucu sunucudan ayrılamaz. Sunucuyu silebilir veya devretmelisin.');
      removeUserFromServerCalls(meId, serverId);
      run('DELETE FROM server_members WHERE server_id = ? AND user_id = ?', serverId, meId);
      notifyServerRefresh(serverId);
      notifyUsers([meId], { type: 'server:removed', serverId, reason: 'left' });
      return json({ ok: true });
    }

    if (c === 'channels' && method === 'POST') {
      requireManager(serverId, meId);
      const body = await readBody(req);
      const name = normalizeChannelName(body.name);
      if (name.length < 1) throw new HttpError(400, 'Kanal adı geçersiz.');
      const type = body.type === 'voice' ? 'voice' : 'text';
      const topic = asString(body.topic).trim().slice(0, 120);
      const maxPosition = one<{ pos: number }>('SELECT COALESCE(MAX(position), 0) AS pos FROM channels WHERE server_id = ?', serverId)?.pos ?? 0;
      const result = run(
        'INSERT INTO channels (server_id, name, type, topic, position, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        serverId,
        name,
        type,
        topic,
        maxPosition + 1,
        now(),
      );
      notifyServerRefresh(serverId);
      return json({ channel: { id: Number(result.lastInsertRowid), serverId, name, type, topic, position: maxPosition + 1 } }, 201);
    }

    if (c === 'emojis' && method === 'POST') {
      requireManager(serverId, meId);
      const body = await readBody(req);
      const name = asString(body.name).trim().toLocaleLowerCase('en-US').replace(/^:|:$/g, '');
      if (!/^[a-z0-9_]{2,20}$/.test(name)) throw new HttpError(400, 'Emoji adı 2-20 karakter olmalı (küçük harf, rakam, alt çizgi).');
      if (!isUploadedUrl(body.url)) throw new HttpError(400, 'Emoji görseli yüklenemedi.');
      if (one('SELECT 1 AS ok FROM server_emojis WHERE server_id = ? AND name = ?', serverId, name)) {
        throw new HttpError(409, 'Bu adla bir emoji zaten var.');
      }
      const result = run('INSERT INTO server_emojis (server_id, name, url, created_by, created_at) VALUES (?, ?, ?, ?, ?)', serverId, name, body.url, meId, now());
      notifyServerRefresh(serverId);
      return json({ emoji: { id: Number(result.lastInsertRowid), serverId, name, url: body.url } }, 201);
    }
  }

  // ---- Channels ----
  if (a === 'channels' && b && !c) {
    const channelId = asId(b);
    const channel = one('SELECT * FROM channels WHERE id = ?', channelId);
    if (!channel) throw new HttpError(404, 'Kanal bulunamadı.');
    if (method === 'PATCH') {
      requireManager(channel.server_id, meId);
      const body = await readBody(req);
      const updates: string[] = [];
      const values: any[] = [];
      if (body.name !== undefined) {
        const name = normalizeChannelName(body.name);
        if (!name) throw new HttpError(400, 'Kanal adı geçersiz.');
        updates.push('name = ?');
        values.push(name);
      }
      if (body.topic !== undefined) {
        updates.push('topic = ?');
        values.push(asString(body.topic).trim().slice(0, 120));
      }
      if (updates.length > 0) {
        run(`UPDATE channels SET ${updates.join(', ')} WHERE id = ?`, ...values, channelId);
        notifyServerRefresh(channel.server_id);
      }
      const updated = one('SELECT id, server_id AS serverId, name, type, topic, position FROM channels WHERE id = ?', channelId);
      return json({ channel: updated });
    }
    if (method === 'DELETE') {
      requireManager(channel.server_id, meId);
      if (channel.type === 'text') {
        const textCount = one<{ count: number }>("SELECT COUNT(*) AS count FROM channels WHERE server_id = ? AND type = 'text'", channel.server_id)?.count ?? 0;
        if (textCount <= 1) throw new HttpError(400, 'Sunucuda en az bir metin kanalı kalmalı.');
      }
      if (channel.type === 'voice') {
        forceEndRoom(`channel:${channelId}`);
        forceEndVoiceChannel(channelId);
      }
      run('DELETE FROM channels WHERE id = ?', channelId);
      run('DELETE FROM messages WHERE channel_id = ?', channelId);
      notifyUsers(getServerMemberIds(channel.server_id), {
        type: 'channel:removed',
        serverId: channel.server_id,
        channelId,
      });
      return json({ ok: true });
    }
  }

  // ---- Custom emojis ----
  if (a === 'emojis' && b && !c && method === 'DELETE') {
    const emojiId = asId(b);
    const emoji = one('SELECT * FROM server_emojis WHERE id = ?', emojiId);
    if (!emoji) throw new HttpError(404, 'Emoji bulunamadı.');
    requireManager(emoji.server_id, meId);
    run('DELETE FROM server_emojis WHERE id = ?', emojiId);
    notifyServerRefresh(emoji.server_id);
    return json({ ok: true });
  }

  throw new HttpError(404, 'İşlem bulunamadı.');
}

function resolveReply(value: unknown, channelId: number | null, dmId: number | null): number | null {
  const replyId = asId(value);
  if (!replyId) return null;
  const replied = one('SELECT channel_id, dm_id FROM messages WHERE id = ?', replyId);
  if (!replied) return null;
  if (channelId !== null && replied.channel_id === channelId) return replyId;
  if (dmId !== null && replied.dm_id === dmId) return replyId;
  return null;
}

// ---------------------------------------------------------------------------
// Static files & server
// ---------------------------------------------------------------------------

const DIST_DIR = path.join(ROOT, 'dist');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};

/** Serves the UI that was packed into the compiled exe. */
function embeddedResponse(pathname: string): Response | null {
  let key = pathname === '/' ? '/index.html' : pathname;
  let data = EMBEDDED[key];
  const isAppRoute = !pathname.startsWith('/api') && !pathname.startsWith('/uploads') && !pathname.startsWith('/ws');
  if (!data && isAppRoute && !/\.[a-z0-9]+$/i.test(pathname)) {
    key = '/index.html';
    data = EMBEDDED[key];
  }
  if (!data) return null;
  const type = MIME_TYPES[path.extname(key).toLowerCase()] ?? 'application/octet-stream';
  return new Response(Buffer.from(data, 'base64'), { headers: { 'Content-Type': type } });
}

async function serveStatic(pathname: string): Promise<Response> {
  const embedded = embeddedResponse(pathname);
  if (embedded) return embedded;
  let relative = pathname;
  if (relative === '/') relative = '/index.html';
  const safePath = path.normalize(relative).replace(/^([/\\])+/, '');
  const filePath = path.join(DIST_DIR, safePath);
  if (!filePath.startsWith(DIST_DIR)) return new Response('Not found', { status: 404 });
  const file = Bun.file(filePath);
  if (await file.exists()) return new Response(file);
  if (!pathname.startsWith('/api') && !pathname.startsWith('/uploads') && !pathname.startsWith('/ws')) {
    const indexFile = Bun.file(path.join(DIST_DIR, 'index.html'));
    if (await indexFile.exists()) return new Response(indexFile);
  }
  return new Response('Not found', { status: 404 });
}

const parsedPort = Number(process.env.PORT);
const PORT = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3001;
const HOST = process.env.HOST ?? '127.0.0.1';

function isExistingOrbit(port: number): Promise<boolean> {
  return fetch(`http://127.0.0.1:${port}/api/ping`, { signal: AbortSignal.timeout(800) })
    .then((res) => (res.ok ? res.json() : null))
    .then((data: any) => data?.app === 'voxa' || data?.app === 'orbit')
    .catch(() => false);
}

const TRAY_SCRIPT = String.raw`param(
  [string]$ExePath,
  [int]$ServerPid,
  [string]$Url,
  [string]$NotifyFile
)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$notify = New-Object System.Windows.Forms.NotifyIcon
try {
  $notify.Icon = [System.Drawing.Icon]::ExtractAssociatedIcon($ExePath)
} catch {
  $notify.Icon = [System.Drawing.SystemIcons]::Application
}
$notify.Text = 'Voxa - arka planda çalışıyor'
$notify.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$openItem = $menu.Items.Add("Voxa'yı Aç")
$exitItem = $menu.Items.Add('Çıkış')
$notify.ContextMenuStrip = $menu

$openAction = {
  try { Start-Process -FilePath $ExePath } catch { }
}
$openItem.add_Click($openAction)
$notify.add_DoubleClick($openAction)

$exitItem.add_Click({
  try { Invoke-WebRequest -Uri ($Url + '/api/shutdown') -Method Post -UseBasicParsing -TimeoutSec 2 | Out-Null } catch { }
  try { $notify.Visible = $false; $notify.Dispose() } catch { }
  [System.Windows.Forms.Application]::Exit()
  [Environment]::Exit(0)
})

function Show-Notify {
  if ($NotifyFile -and (Test-Path $NotifyFile)) {
    Remove-Item $NotifyFile -Force -ErrorAction SilentlyContinue
    try {
      $notify.ShowBalloonTip(3000, 'Voxa', 'Voxa arka planda çalışıyor. Açmak için simgeye tıkla.', [System.Windows.Forms.ToolTipIcon]::Info)
    } catch { }
  }
}
Show-Notify

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 1200
$timer.add_Tick({
  if (-not (Get-Process -Id $ServerPid -ErrorAction SilentlyContinue)) {
    $timer.Stop()
    try { $notify.Visible = $false; $notify.Dispose() } catch { }
    [System.Windows.Forms.Application]::Exit()
    return
  }
  Show-Notify
})
$timer.Start()

[System.Windows.Forms.Application]::Run()
`;

let trayProc: ReturnType<typeof Bun.spawn> | null = null;
let shutdownTimer: ReturnType<typeof setTimeout> | null = null;

function closeAppWindows() {
  if (process.platform !== 'win32') return;
  const profile = path.join(DATA_DIR, 'window');
  const ps =
    "Get-CimInstance Win32_Process -Filter \"Name='msedge.exe'\" | Where-Object { $_.CommandLine -like '*" +
    profile.replace(/'/g, "''") +
    "*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }";
  try {
    Bun.spawn(['powershell.exe', '-NoProfile', '-WindowStyle', 'Hidden', '-Command', ps], {
      stdin: 'ignore',
      stdout: 'ignore',
      stderr: 'ignore',
      windowsHide: true,
    });
  } catch {
    // The window is already closed.
  }
}

function ensureTray(notify = false) {
  if (process.platform !== 'win32' || !COMPILED || process.env.VOXA_DESKTOP === '1') return;
  const scriptPath = path.join(DATA_DIR, 'voxa-tray.ps1');
  const notifyFile = path.join(DATA_DIR, 'tray-notify');
  try {
    writeFileSync(scriptPath, TRAY_SCRIPT, 'utf8');
    if (notify) writeFileSync(notifyFile, String(Date.now()), 'utf8');
  } catch {
    return;
  }
  if (trayProc && trayProc.exitCode === null) return;
  try {
    trayProc = Bun.spawn(
      [
        'powershell.exe',
        '-NoProfile',
        '-STA',
        '-WindowStyle',
        'Hidden',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        scriptPath,
        '-ExePath',
        process.execPath,
        '-ServerPid',
        String(process.pid),
        '-Url',
        `http://127.0.0.1:${PORT}`,
        '-NotifyFile',
        notifyFile,
      ],
      { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore', windowsHide: true },
    );
  } catch {
    trayProc = null;
  }
}

function shutdownServer() {
  cancelScheduledShutdown();
  try {
    closeAppWindows();
  } catch {
    // ignore
  }
  try {
    trayProc?.kill();
  } catch {
    // ignore
  }
  trayProc = null;
  setTimeout(() => process.exit(0), 200);
}

function scheduleShutdown() {
  if (shutdownTimer) return;
  shutdownTimer = setTimeout(() => {
    shutdownTimer = null;
    shutdownServer();
  }, 1400);
}

function cancelScheduledShutdown() {
  if (!shutdownTimer) return;
  clearTimeout(shutdownTimer);
  shutdownTimer = null;
}

function openAppWindow(url: string) {
  const opts = { stdout: 'ignore' as const, stderr: 'ignore' as const, stdin: 'ignore' as const, detached: true };

  if (process.platform === 'win32') {
    const candidates = [
      process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ].filter((p): p is string => !!p && existsSync(p));
    const browser = candidates[0];
    const profile = path.join(DATA_DIR, 'window');
    if (browser) {
      const argList = ['--new-window', `--app=${url}`, `--user-data-dir=${profile}`, '--window-size=1360,860', '--no-first-run', '--no-default-browser-check'];
      Bun.spawn([browser, ...argList], { ...opts, windowsHide: true });
      return;
    }
    // explorer.exe opens a URL with the default browser without any console window.
    Bun.spawn(['explorer.exe', url], { ...opts, windowsHide: true });
    return;
  }
  if (process.platform === 'darwin') Bun.spawn(['open', url], opts);
  else Bun.spawn(['xdg-open', url], opts);
}

function startServer(port: number) {
  return Bun.serve<{ userId: number }>({
  port,
  hostname: HOST,
  maxRequestBodySize: 8 * 1024 * 1024,

  async fetch(req, srv) {
    const url = new URL(req.url);

    if (req.method === 'OPTIONS') {
      return applySecurityHeaders(req, new Response(null, { status: 204 }));
    }

    if (url.pathname === '/ws') {
      const origin = req.headers.get('origin');
      if (origin && !isAllowedOrigin(origin)) {
        return new Response('Forbidden origin', { status: 403 });
      }
      const token = url.searchParams.get('token') ?? '';
      const session = token
        ? one<{ user_id: number }>('SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?', token, now())
        : null;
      if (!session) return new Response('Unauthorized', { status: 401 });
      if (srv.upgrade(req, { data: { userId: session.user_id } })) return undefined as unknown as Response;
      return new Response('WebSocket upgrade failed', { status: 400 });
    }

    if (url.pathname === '/api/ping') return applySecurityHeaders(req, json({ app: 'voxa', name: 'Voxa' }));

    if (url.pathname.startsWith('/api/')) {
      try {
        return applySecurityHeaders(req, await handleApi(req, url));
      } catch (error) {
        if (error instanceof HttpError) return applySecurityHeaders(req, json({ error: error.message }, error.status));
        console.error('[api] unexpected error:', error);
        return applySecurityHeaders(req, json({ error: 'Sunucuda beklenmeyen bir hata oluştu.' }, 500));
      }
    }

    if (url.pathname.startsWith('/uploads/')) {
      const name = path.basename(url.pathname);
      if (!/^[a-zA-Z0-9_-]+\.(png|jpg|webp|gif)$/.test(name)) {
        return applySecurityHeaders(req, new Response('Not found', { status: 404 }));
      }
      const file = Bun.file(path.join(UPLOADS_DIR, name));
      if (!(await file.exists())) return applySecurityHeaders(req, new Response('Not found', { status: 404 }));
      return applySecurityHeaders(
        req,
        new Response(file, {
          headers: {
            'Cache-Control': 'public, max-age=31536000, immutable',
            'Content-Security-Policy': "default-src 'none'",
          },
        }),
      );
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      const r = await serveStatic(url.pathname);
      return applySecurityHeaders(req, r);
    }
    return applySecurityHeaders(req, new Response('Not found', { status: 404 }));
  },

  websocket: {
    open(ws) {
      const userId = ws.data.userId;
      let sockets = socketsByUser.get(userId);
      const wasOffline = !sockets || sockets.size === 0;
      if (!sockets) {
        sockets = new Set();
        socketsByUser.set(userId, sockets);
      }
      sockets.add(ws);

      const onlineUserIds: number[] = [];
      for (const [id, set] of socketsByUser) if (set.size > 0) onlineUserIds.push(id);
      ws.send(JSON.stringify({ type: 'ready', onlineUserIds }));
      sendVoiceSnapshot(ws);
      sendVoiceRoomsSnapshot(ws);
      if (wasOffline) broadcastAll({ type: 'presence', userId, online: true }, ws);
    },

    message(ws, raw) {
      if (typeof raw !== 'string') {
        handleVoiceAudio(ws, raw as Uint8Array);
        return;
      }
      handleSocketMessage(ws, raw);
    },

    close(ws) {
      leaveVoiceRoom(ws);
      const userId = ws.data.userId;
      const calls = socketCalls.get(ws);
      if (calls) {
        for (const [room, peerId] of [...calls.entries()]) removeCallParticipant(room, peerId);
        socketCalls.delete(ws);
      }
      const sockets = socketsByUser.get(userId);
      if (sockets) {
        sockets.delete(ws);
        if (sockets.size === 0) {
          socketsByUser.delete(userId);
          broadcastAll({ type: 'presence', userId, online: false });
        }
      }
    },
  },
});
}

let server: ReturnType<typeof startServer>;
try {
  server = startServer(PORT);
} catch (error) {
  // Port already in use: if it is another Orbit instance, just open its window (no random port).
  const isOrbit = await isExistingOrbit(PORT);
  if (isOrbit) {
    openAppWindow(`http://127.0.0.1:${PORT}`);
    setTimeout(() => process.exit(0), 2000);
    await new Promise(() => {});
  }
  // Otherwise fail clearly instead of binding a random port.
  writeFileSync(path.join(DATA_DIR, 'orbit-error.log'), `Port ${PORT} is in use by another program. ${String(error)}`);
  console.error(`Port ${PORT} is in use by another program.`);
  process.exit(1);
}

const actualHost = HOST === '0.0.0.0' || HOST === '::' ? '127.0.0.1' : HOST;
const appUrl = `http://${actualHost}:${server.port}`;
console.log(`Voxa API ready on ${appUrl}`);

// Periodically purge expired sessions so the database stays clean.
run('DELETE FROM sessions WHERE expires_at <= ?', now());
const sessionCleanupTimer = setInterval(() => {
  try {
    run('DELETE FROM sessions WHERE expires_at <= ?', now());
  } catch {
    // ignore
  }
}, 60 * 60 * 1000);
if (typeof sessionCleanupTimer.unref === 'function') sessionCleanupTimer.unref();

if ((COMPILED || process.argv.includes('--open')) && !process.env.ORBIT_NO_WINDOW) {
  openAppWindow(appUrl);
}

export { server, db };
