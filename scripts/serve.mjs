// Tiny static file server for local development and the end-to-end test. No dependencies.
// Usage: node scripts/serve.mjs [port]   (default 3000)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.wasm': 'application/wasm', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.md': 'text/markdown; charset=utf-8',
};

// Run api/<name>.js the way Vercel does: export GET(request) → Response.
async function api(path, req, res){
  try {
    const mod = await import(join(ROOT, path + '.js'));
    if (req.method !== 'GET' || !mod.GET) { res.writeHead(405).end(); return; }
    const r = await mod.GET(new Request(new URL(req.url, `http://${req.headers.host}`)));
    res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
  } catch (e) { console.error(e); res.writeHead(500).end('API error'); }
}

export function serve(port = 3000){
  const server = createServer(async (req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (/^\/api\/[\w-]+$/.test(path)) return api(path, req, res); // same handlers Vercel runs
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(ROOT, path));
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end('Not found'); }
  });
  return new Promise(ok => server.listen(port, () => ok(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = +(process.argv[2] || 3000);
  await serve(port);
  console.log(`Serving ${ROOT} at http://localhost:${port}`);
}
