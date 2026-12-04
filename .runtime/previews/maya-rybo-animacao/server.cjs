const http = require('http');
const fs = require('fs');
const path = require('path');
const types = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.png':'image/png','.ttf':'font/ttf'};
http.createServer((request, response) => {
  const name = request.url === '/' ? 'index.html' : request.url.slice(1).split('?')[0];
  if (!/^[\w.-]+$/.test(name) || !types[path.extname(name)]) { response.writeHead(404).end(); return; }
  response.setHeader('Content-Type', types[path.extname(name)]);
  const stream=fs.createReadStream(path.join(__dirname,name));
  stream.on('error', () => response.writeHead(404).end());stream.pipe(response);
}).listen(5898, '127.0.0.1');
