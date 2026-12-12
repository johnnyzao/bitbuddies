const assets = /^\/circuit\/(?:(?:assets|hub)\/)?[a-z0-9-]+\.(?:js|css|png|ttf|txt)$/;
const invite = /^\/i\/[A-Za-z0-9_-]{32}$/;
const endpoints = new Set([
  '/api/circuit/account', '/api/circuit/hosting', '/api/circuit/frame', '/api/circuit/world',
  '/api/circuit/world/uplink', '/api/circuit/relay/poll', '/api/circuit/relay/close',
]);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.origin !== env.CIRCUIT_ORIGIN) return new Response(null, { status: 404 });
    const path = url.pathname;
    const allowed = request.method === 'POST' ? endpoints.has(path)
      : (request.method === 'GET' || request.method === 'HEAD') &&
        (path === '/' || path === '/health' || path === '/circuit/' || path === '/circuit/google/' ||
          assets.test(path) || invite.test(path));
    if (!allowed) return new Response(null, { status: 404 });
    // VPC selects the fixed Docker service and port. The URL supplies the trusted Host.
    url.protocol = 'http:';
    try { return await env.CIRCUIT_HTTP.fetch(new Request(url, request), { redirect: 'manual' }); }
    catch { return new Response('Circuit unavailable', { status: 502, headers: { 'Cache-Control': 'no-store' } }); }
  },
};
