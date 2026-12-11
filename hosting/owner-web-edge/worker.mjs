export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.origin !== env.ENTRY || (env.ENTRY === env.OFFICE && url.pathname.startsWith('/api/host/'))) {
      return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    // The VPC binding fixes the downstream service and port independently of this URL.
    url.protocol = 'http:';
    try { return await env.PRIVATE_ORIGIN.fetch(new Request(url, request), { redirect: 'manual' }); }
    catch { return new Response('Office not reachable', { status: 502, headers: { 'Cache-Control': 'no-store' } }); }
  },
};
