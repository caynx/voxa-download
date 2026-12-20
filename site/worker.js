const FILE_NAME = 'VoxaSetup.exe';

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function downloadHeaders(size) {
  const headers = {
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': 'attachment; filename="VoxaSetup.exe"',
    'Cache-Control': 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  };
  if (typeof size === 'number') headers['Content-Length'] = String(size);
  return headers;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/upload' && request.method === 'PUT') {
      const token = request.headers.get('x-upload-key') || '';
      if (!env.UPLOAD_KEY || !safeEqual(token, env.UPLOAD_KEY)) {
        return new Response('Yasak', { status: 403 });
      }
      if (!request.body) return new Response('Dosya yok', { status: 400 });
      await env.FILES.put(FILE_NAME, request.body, {
        httpMetadata: { contentType: 'application/octet-stream' },
      });
      return Response.json({ ok: true, name: FILE_NAME });
    }

    if (url.pathname === '/download' || url.pathname === `/${FILE_NAME}`) {
      if (!env.FILES) return new Response('Depolama bağlı değil', { status: 500 });
      const object = await env.FILES.get(FILE_NAME);
      if (!object) {
        return new Response('Kurulum dosyası henüz yüklenmedi.', {
          status: 404,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
      const headers = downloadHeaders(object.size);
      if (request.method === 'HEAD') return new Response(null, { headers });
      return new Response(object.body, { headers });
    }

    return env.ASSETS.fetch(request);
  },
};
