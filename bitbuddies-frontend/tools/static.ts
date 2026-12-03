import { createReadStream, statSync, type Stats } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { tr } from '../../shared/i18n';

const contentTypes = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
}));

const plainText = 'text/plain; charset=utf-8';
type File = { path: string; stats: Stats };

function openFile(path: string): File | undefined {
  try {
    const stats = statSync(path, { throwIfNoEntry: false });
    if (stats?.isFile()) return { path, stats };
  } catch {
    // An unreadable path cannot be served as a regular file.
  }
}

function sameRepresentation(headers: IncomingMessage['headers'], tag: string, modified: number): boolean {
  const validators = headers['if-none-match'];
  if (typeof validators === 'string' && validators.trim() !== '') {
    for (const raw of validators.split(',')) {
      const validator = raw.trim();
      if (validator === '*' || (validator.startsWith('W/') ? validator.slice(2) : validator) === tag) return true;
    }
    return false;
  }
  const timestamp = headers['if-modified-since'];
  return typeof timestamp === 'string' && Math.floor(modified / 1000) * 1000 <= Date.parse(timestamp);
}

function sendFile(req: IncomingMessage, res: ServerResponse, file: File, immutable = false): void {
  const { size, mtimeMs } = file.stats;
  const tag = `"${size.toString(16)}-${Math.floor(mtimeMs).toString(16)}"`;
  res.setHeader('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
  res.setHeader('ETag', 'W/' + tag);
  res.setHeader('Last-Modified', new Date(mtimeMs).toUTCString());
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');

  if (sameRepresentation(req.headers, tag, mtimeMs)) {
    res.statusCode = 304;
    res.end();
  } else {
    res.statusCode = 200;
    res.setHeader('Content-Type', contentTypes.get(extname(file.path).toLowerCase()) ?? 'application/octet-stream');
    res.setHeader('Content-Length', size);
    if (req.method === 'HEAD') res.end();
    else createReadStream(file.path).on('error', () => res.destroy()).pipe(res);
  }
}

/** Serve a development mount using its mount-relative URL. */
export function createStaticHandler(directory: string) {
  const root = resolve(directory);
  return (req: IncomingMessage, res: ServerResponse, pathname: string): void => {
    const text = (code: number, message: string, headers: Record<string, string> = {}) => {
      res.writeHead(code, { 'Content-Type': plainText, ...headers });
      res.end(message);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return text(405, tr("Method not allowed"), { Allow: 'GET, HEAD' });
    }
    if (!openFile(join(root, 'index.html'))) {
      return text(503, tr("The browser files are missing. Build them with npm run build or start the development server with npm run dev."), { 'Cache-Control': 'no-store' });
    }

    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      return text(400, tr("Invalid path"));
    }

    const path = resolve(root, '.' + decoded);
    if (path === root || path.startsWith(root + sep)) {
      const file = path === root ? undefined : openFile(path);
      if (file) return sendFile(req, res, file, decoded.startsWith('/bundle/'));

      const index = openFile(join(path, 'index.html'));
      if (index) {
        if (pathname.endsWith('/')) return sendFile(req, res, index);
        const { search } = new URL(req.url ?? pathname, 'http://localhost');
        // Vite supplies a mount-relative path here. Keep the existing redirect contract.
        res.writeHead(308, { Location: pathname + '/' + search });
        res.end();
        return;
      }
    }
    text(404, tr("Not found"), { 'Cache-Control': 'no-store' });
  };
}
