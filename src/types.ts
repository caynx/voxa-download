export type User = {
  id: number;
  username: string;
  tag: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string;
  accent: string;
  createdAt: number;
};

export type PresenceUser = User & { online: boolean };

export type Relation = 'friend' | 'incoming' | 'outgoing' | 'none';
export type SearchUser = PresenceUser & { relation: Relation };

export type FriendRequest = {
  id: number;
  user: PresenceUser;
  createdAt: number;
};

export type LastMessagePreview = {
  content: string;
  createdAt: number;
  authorId: number;
  authorName: string;
};

export type DM = {
  id: number;
  user: PresenceUser;
  createdAt: number;
  lastMessage: LastMessagePreview | null;
};

export type Role = 'owner' | 'admin' | 'member';

export type ServerSummary = {
  id: number;
  name: string;
  iconUrl: string | null;
  ownerId: number;
  inviteCode: string;
  role: Role;
  memberCount: number;
};

export type ChannelType = 'text' | 'voice';

export type Channel = {
  id: number;
  serverId: number;
  name: string;
  type: ChannelType;
  topic: string;
  position: number;
};

export type ServerMember = {
  user: PresenceUser;
  role: Role;
  joinedAt: number;
};

export type ServerEmoji = {
  id: number;
  serverId: number;
  name: string;
  url: string;
};

export type ServerDetail = {
  id: number;
  name: string;
  description: string;
  iconUrl: string | null;
  ownerId: number;
  inviteCode: string;
  createdAt: number;
  role: Role;
  channels: Channel[];
  members: ServerMember[];
  emojis: ServerEmoji[];
};

export type AppState = {
  user: User;
  friends: PresenceUser[];
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
  dms: DM[];
  servers: ServerSummary[];
};

export type Reaction = {
  emoji: string;
  count: number;
  me: boolean;
};

export type ReplyPreview = {
  id: number;
  content: string;
  author: Pick<User, 'id' | 'displayName' | 'username' | 'avatarUrl'>;
};

export type Message = {
  id: number;
  channelId: number | null;
  dmId: number | null;
  content: string;
  author: User;
  createdAt: number;
  editedAt: number | null;
  replyTo: ReplyPreview | null;
  reactions: Reaction[];
};

export type AuthResponse = {
  token: string;
  user: User;
};

export type ScopeType = 'channel' | 'dm';

export type CallContext =
  | { type: 'channel'; serverId: number; serverName: string; channelId: number; channelName: string }
  | { type: 'dm'; dmId: number; userId: number; userName: string };

export type PeerMedia = {
  cameraStreamId: string | null;
  screenStreamId: string | null;
};

export type CallParticipant = {
  peerId: string;
  userId: number;
  media?: PeerMedia;
};

export type CallInfo = {
  room: string;
  title: string;
  context: CallContext;
  selfPeerId: string | null;
  participants: CallParticipant[];
  micOn: boolean;
  cameraOn: boolean;
  screenOn: boolean;
};

export type RemoteStreams = {
  audio?: MediaStream;
  camera?: MediaStream;
  screen?: MediaStream;
};

export type TypingUser = {
  id: number;
  username: string;
  displayName: string;
  avatarUrl: string | null;
};

export type ToastTone = 'info' | 'error' | 'success';
export type ToastFn = (message: string, tone?: ToastTone) => void;
export type FriendsTab = 'all' | 'online' | 'pending' | 'add';
export type ServerSettingsTab = 'general' | 'invite' | 'channels' | 'emojis' | 'danger';
