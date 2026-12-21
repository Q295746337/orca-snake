import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)));
const PORT = Number.parseInt(process.env.PORT ?? '4173', 10);
const HOST = process.env.HOST ?? '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function resolveRequestPath(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0]);
  } catch {
    return null;
  }
  if (decoded === '/' || decoded === '') {
    decoded = '/index.html';
  }
  if (decoded.includes('\0')) {
    return null;
  }
  if (decoded.split(/[\\/]/).some((segment) => segment.startsWith('.'))) {
    return null;
  }
  const candidate = resolve(ROOT, normalize(join('.', decoded)));
  if (candidate === ROOT || !candidate.startsWith(ROOT + sep)) {
    return null;
  }
  return candidate;
}

const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end('Method Not Allowed');
    return;
  }
  const target = resolveRequestPath(req.url ?? '/');
  if (!target) {
    res.writeHead(404, { 'Content-Type': MIME['.txt'] });
    res.end('Not Found');
    return;
  }
  try {
    const info = await stat(target);
    const filePath = info.isDirectory() ? join(target, 'index.html') : target;
    const body = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'EISDIR') {
      res.writeHead(404, { 'Content-Type': MIME['.txt'] });
      res.end('Not Found');
      return;
    }
    res.writeHead(500, { 'Content-Type': MIME['.txt'] });
    res.end('Internal Server Error');
  }
});

server.on('error', (error) => {
  if (error?.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Set PORT to another value.`);
  } else {
    console.error(error);
  }
  process.exitCode = 1;
});

server.listen(PORT, HOST, () => {
  console.log(`Orca Snake running at http://${HOST}:${PORT}`);
});
