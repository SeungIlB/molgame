import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import game from './api/game.ts';

// Vercel serves public/ in production; do the same here so the browser client works locally.
const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
};
const files = new Map(['index.html', 'game.css', 'game.js', 'molgame.mjs', 'terminal.svg'].map(name => ['/' + name, name]));
files.set('/', 'index.html');

const server = createServer(async (req, res) => {
  const name = files.get(new URL(req.url ?? '/', 'http://localhost').pathname);
  if (!name) return game.emit('request', req, res);
  try {
    const body = await readFile(new URL('./public/' + name, import.meta.url));
    res.writeHead(200, { 'content-type': contentTypes[extname(name)], 'cache-control': 'no-store' }).end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('npm run build를 먼저 실행하세요.');
  }
});
server.on('upgrade', (req, socket, head) => game.emit('upgrade', req, socket, head));
const port = Number(process.env.PORT ?? 3000);
server.listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}  (ws://127.0.0.1:${port})`));
