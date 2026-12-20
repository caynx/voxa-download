// GitHub Releases + GitHub Pages deploy for the Voxa download site.
// Usage: bun run deploy:site   (needs .github-token file or GITHUB_TOKEN env)
// Env: GITHUB_OWNER (optional, defaults to the token's user), GITHUB_REPO (default "voxa-download"), RELEASE_TAG (default "v1.0.0")
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dir, '..');
const API = 'https://api.github.com';
const API_VERSION = '2022-11-28';

const tokenFile = path.join(root, '.github-token');
const token = (process.env.GITHUB_TOKEN || (existsSync(tokenFile) ? readFileSync(tokenFile, 'utf8') : '')).trim();
if (!token) {
  console.error('GitHub token yok. Proje kökünde .github-token dosyasına token yaz veya GITHUB_TOKEN ver.');
  process.exit(1);
}
const repoName = process.env.GITHUB_REPO || 'voxa-download';
const tag = process.env.RELEASE_TAG || 'v1.0.0';
const setupPath = path.join(root, 'release', 'VoxaSetup.exe');
if (!existsSync(setupPath)) {
  console.error('release/VoxaSetup.exe bulunamadı. Önce "bun run build:installer" çalıştır.');
  process.exit(1);
}
const sizeBytes = statSync(setupPath).size;

async function api(urlPath: string, opts: RequestInit = {}): Promise<{ status: number; json: any; text: string }> {
  const res = await fetch(urlPath.startsWith('http') ? urlPath : API + urlPath, {
    ...opts,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': API_VERSION,
      'User-Agent': 'voxa-deploy',
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}

function must(label: string, res: { status: number; text: string }) {
  if (res.status < 200 || res.status >= 300) {
    console.error(`${label} başarısız (${res.status}): ${res.text.slice(0, 400)}`);
    process.exit(1);
  }
}

// 1. Identify the user.
let owner = (process.env.GITHUB_OWNER || '').trim();
if (!owner) {
  const me = await api('/user');
  must('Kullanıcı bilgisi', me);
  owner = me.json.login;
}
console.log('GitHub:', owner + '/' + repoName);

// 2. Find or create the public repository.
let repo = await api(`/repos/${owner}/${repoName}`);
if (repo.status === 404) {
  const created = await api('/user/repos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: repoName,
      description: 'Voxa indirme sitesi ve sürüm dosyaları',
      private: false,
      has_issues: false,
      has_wiki: false,
      auto_init: true,
    }),
  });
  must('Depo oluşturma', created);
  repo = created;
  await new Promise((r) => setTimeout(r, 1500));
} else {
  must('Depo bilgisi', repo);
}
let defaultBranch: string = repo.json?.default_branch || 'main';
if (!repo.json?.size) defaultBranch = defaultBranch || 'main';

const downloadUrl = `https://github.com/${owner}/${repoName}/releases/latest/download/VoxaSetup.exe`;
const pagesUrl = `https://${owner}.github.io/${repoName}/`;

// 3. Render the landing page.
let html = readFileSync(path.join(root, 'site', 'public', 'index.html'), 'utf8');
html = html.split('__DOWNLOAD_URL__').join(downloadUrl);
html = html.split('__SIZE_MB__').join(String(Math.round(sizeBytes / (1024 * 1024))));

async function putFile(filePath: string, content: Buffer | string, message: string) {
  const b64 = Buffer.from(content).toString('base64');
  for (let attempt = 0; attempt < 2; attempt++) {
    const existing = await api(`/repos/${owner}/${repoName}/contents/${encodeURIComponent(filePath)}?ref=${encodeURIComponent(defaultBranch)}`);
    const body: any = { message, content: b64 };
    if (existing.status === 200 && existing.json?.sha) body.sha = existing.json.sha;
    const res = await api(`/repos/${owner}/${repoName}/contents/${encodeURIComponent(filePath)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(attempt === 0 ? { ...body, branch: defaultBranch } : body),
    });
    if (res.status >= 200 && res.status < 300) {
      console.log('Yüklendi:', filePath);
      return;
    }
    if (attempt === 1) {
      console.error(`Dosya yüklenemedi (${res.status}) ${filePath}: ${res.text.slice(0, 300)}`);
      process.exit(1);
    }
  }
}

await putFile('.nojekyll', '', 'Site: Jekyll kapalı');
await putFile('index.html', html, 'Site: indirme sayfası güncellendi');
await putFile('favicon.ico', readFileSync(path.join(root, 'site', 'public', 'favicon.ico')), 'Site: simge');

// 4. Enable GitHub Pages (branch root).
const pages = await api(`/repos/${owner}/${repoName}/pages`);
if (pages.status === 404) {
  const createdPages = await api(`/repos/${owner}/${repoName}/pages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source: { branch: defaultBranch, path: '/' } }),
  });
  must('GitHub Pages açma', createdPages);
  console.log('GitHub Pages açıldı.');
} else {
  console.log('GitHub Pages zaten açık.');
}

// 5. Release asset.
let release = await api(`/repos/${owner}/${repoName}/releases/tags/${encodeURIComponent(tag)}`);
if (release.status === 404) {
  release = await api(`/repos/${owner}/${repoName}/releases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tag_name: tag,
      name: `Voxa ${tag.replace(/^v/, '')}`,
      body: 'Voxa Windows kurulum dosyası (VoxaSetup.exe).',
      draft: false,
      prerelease: false,
    }),
  });
  must('Sürüm oluşturma', release);
}
const releaseId = release.json.id;
const assets: any[] = [];
for (let page = 1; page <= 5; page++) {
  const list = await api(`/repos/${owner}/${repoName}/releases/${releaseId}/assets?per_page=100&page=${page}`);
  must('Sürüm dosyaları', list);
  const items = list.json || [];
  assets.push(...items);
  if (items.length < 100) break;
}
for (const asset of assets) {
  if (asset.name === 'VoxaSetup.exe') {
    const del = await api(`/repos/${owner}/${repoName}/releases/assets/${asset.id}`, { method: 'DELETE' });
    must('Eski kurulum dosyasını silme', del);
    console.log('Eski VoxaSetup.exe silindi.');
  }
}

console.log('Kurulum yükleniyor:', (sizeBytes / (1024 * 1024)).toFixed(1), 'MB ...');
const uploadBase = String(release.json.upload_url).replace(/\{.*\}$/, '');
const uploadUrl = `${uploadBase}?name=${encodeURIComponent('VoxaSetup.exe')}`;
const upload = await api(uploadUrl, {
  method: 'POST',
  headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(sizeBytes) },
  body: Bun.file(setupPath),
});
must('Kurulum yükleme', upload);
console.log('Kurulum yüklendi:', upload.json?.browser_download_url || downloadUrl);

// 6. Quick verification.
for (let i = 0; i < 12; i++) {
  const head = await fetch(downloadUrl, { method: 'HEAD', redirect: 'follow' }).catch(() => null);
  if (head && head.ok) {
    console.log('İndirme bağlantısı hazır:', head.status, head.headers.get('content-length'));
    break;
  }
  await new Promise((r) => setTimeout(r, 2500));
}
console.log('Site adresi:', pagesUrl);
