const http = require('http');
const fs = require('fs');
const path = require('path');
const root = __dirname;
http.createServer((request, response) => {
  const file = request.url === '/' ? 'index.html' : request.url.slice(1).split('?')[0];
  if (!['index.html', 'maya.png', 'rybo.png', 'pixelifysans.ttf'].includes(file)) { response.writeHead(404).end(); return; }
  response.setHeader('Content-Type', file.endsWith('.html') ? 'text/html; charset=utf-8' : file.endsWith('.ttf') ? 'font/ttf' : 'image/png');
  fs.createReadStream(path.join(root, file)).on('error', () => response.writeHead(404).end()).pipe(response);
}).listen(5897, '127.0.0.1');
