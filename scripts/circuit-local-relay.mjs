import { createServer } from 'node:https';
import { request } from 'node:http';
import { readFileSync } from 'node:fs';

// The authority stays on the Windows host. The office container reaches an
// HTTPS listener on that host and pins its CA in the private BitBuddies data.
const [keyFile, certificateFile, localPort, authorityPort] = process.argv.slice(2);
const port = Number(localPort), upstream = Number(authorityPort);
const validPort = value => Number.isInteger(value) && value >= 1 && value <= 65535;
if (!keyFile || !certificateFile || !validPort(port) || !validPort(upstream) || port === upstream) {
  throw new Error('Expected TLS key, certificate, loopback listener port and authority port');
}
const allowed = /^\/v1\/circuit\/(frame|office(?:\/sharing)?|account\/(session|logout|request-code|verify-code|choose-name|save-appearance|google-available|google-start|google-finish))$/;
const limit = 128 * 1024;
const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
const server = createServer({
  key: readFileSync(keyFile), cert: readFileSync(certificateFile), minVersion: 'TLSv1.2',
  maxHeaderSize: 4096, headersTimeout: 5000, requestTimeout: 12000,
}, (incoming, outgoing) => {
  const reject = (status, error) => {
    if (!outgoing.headersSent) outgoing.writeHead(status, headers);
    outgoing.end(JSON.stringify({ error }));
  };
  const health = incoming.method === 'GET' && incoming.url === '/health';
  if (!health && (incoming.method !== 'POST' || !allowed.test(incoming.url ?? ''))) return reject(404, 'unknown_route');
  if (!health && (incoming.headers.origin || incoming.headers['sec-fetch-site'])) return reject(403, 'backend_only');
  if (Number(incoming.headers['content-length']) > limit) return reject(413, 'body_too_large');
  const upstreamRequest = request({
    hostname: '127.0.0.1', port: upstream, path: incoming.url, method: incoming.method,
    headers: health ? {} : {
      ...(incoming.headers['content-type'] && { 'Content-Type': incoming.headers['content-type'] }),
      ...(incoming.headers.authorization && { Authorization: incoming.headers.authorization }),
    },
  }, response => {
    if (outgoing.destroyed || outgoing.writableEnded) return response.resume();
    outgoing.writeHead(response.statusCode ?? 502, { ...headers, 'Content-Type': response.headers['content-type'] ?? 'application/octet-stream' });
    response.on('error', () => outgoing.destroy());
    response.pipe(outgoing);
  });
  let bytes = 0;
  incoming.on('data', chunk => {
    bytes += chunk.length;
    if (bytes > limit) upstreamRequest.destroy();
  });
  incoming.on('aborted', () => upstreamRequest.destroy());
  outgoing.on('close', () => upstreamRequest.destroy());
  upstreamRequest.on('error', () => {
    if (outgoing.destroyed || outgoing.writableEnded) return;
    if (outgoing.headersSent) outgoing.destroy();
    else reject(bytes > limit ? 413 : 502, bytes > limit ? 'body_too_large' : 'circuit_unavailable');
  });
  upstreamRequest.setTimeout(11000, () => upstreamRequest.destroy());
  incoming.pipe(upstreamRequest);
});
server.listen(port, '127.0.0.1', () => console.log('Private Circuit TLS relay listening on loopback port ' + port));
