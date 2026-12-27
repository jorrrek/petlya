// Hands out the built game: the `dist` folder, compressed once and remembered.
import fs from 'node:fs/promises';
import path from 'node:path';
import { brotliCompress, constants as zlib } from 'node:zlib';
import { promisify } from 'node:util';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.glb': 'model/gltf-binary', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.svg': 'image/svg+xml',
};
const SQUEEZE = new Set(['.html', '.js', '.css', '.json', '.glb', '.svg']);
const brotli = promisify(brotliCompress);

export function fileServer(root) {
  const packed = new Map(); // file -> { mtime, body }
  return async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
      let name = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (name === '/') name = '/index.html';
      const file = path.join(root, name);
      if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
      const info = await fs.stat(file);
      if (!info.isFile()) return res.writeHead(404).end();
      const ext = path.extname(file);
      const head = {
        'content-type': TYPES[ext] ?? 'application/octet-stream',
        'cache-control': name.startsWith('/build/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        'x-content-type-options': 'nosniff',
        etag: `"${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}"`,
      };
      if (req.headers['if-none-match'] === head.etag) return res.writeHead(304, head).end();
      let body;
      if (SQUEEZE.has(ext) && /\bbr\b/.test(req.headers['accept-encoding'] ?? '')) {
        const old = packed.get(file);
        if (old?.mtime === info.mtimeMs) body = old.body;
        else {
          body = await brotli(await fs.readFile(file), { params: { [zlib.BROTLI_PARAM_QUALITY]: 6 } });
          packed.set(file, { mtime: info.mtimeMs, body });
        }
        head['content-encoding'] = 'br';
      } else body = await fs.readFile(file);
      head['content-length'] = body.length;
      res.writeHead(200, head).end(req.method === 'HEAD' ? undefined : body);
    } catch (e) {
      res.writeHead(e.code === 'ENOENT' ? 404 : 500).end();
    }
  };
}
