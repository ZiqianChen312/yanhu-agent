import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import analyze from './api/analyze.js';

const port = Number(process.env.PORT || 3180);
const types = {html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml'};
const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
  const path = req.url.split('?')[0];
  if (path === '/api/analyze') return analyze(req,res);
  const file = path === '/' ? '/index.html' : path;
  const match = /^\/[\w-]+\.(html|css|js|json|svg)$/.exec(file);
  if (match && ['GET','HEAD'].includes(req.method)) {
    try {
      const data = await readFile(new URL('./public' + file, import.meta.url));
      res.writeHead(200, {'Content-Type':types[match[1]]+'; charset=utf-8','Cache-Control':'no-cache'});
      return res.end(data);
    } catch { /* 非公开文件统一按不存在处理 */ }
  }
  res.writeHead(404);
  res.end('Not found');
});
server.listen(port, '127.0.0.1', () => console.log(`砚湖拜访助手 · http://127.0.0.1:${port}`));
