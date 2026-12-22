/**
 * Servidor de desarrollo sin dependencias. Sirve el proyecto y transpila
 * los .ts al vuelo con el "type stripping" nativo de Node (solo elimina
 * tipos: el código debe usar sintaxis TypeScript borrable).
 *
 * Uso: node --run dev   (PORT=5173 por defecto)
 */
import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.ts': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

export function startDevServer(port: number): Promise<Server> {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
      const file = path.resolve(ROOT, '.' + rel);
      if (!file.startsWith(ROOT + path.sep) || rel.includes('/.')) {
        res.writeHead(403).end('Forbidden');
        return;
      }
      const ext = path.extname(file);
      let body: string | Buffer = await readFile(file);
      if (ext === '.ts') {
        body = stripTypeScriptTypes(body.toString('utf8'), { mode: 'strip', sourceUrl: rel });
      }
      res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(body);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'EISDIR') res.writeHead(404).end('Not found');
      else {
        console.error(err);
        res.writeHead(500).end(String(err));
      }
    }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 5173);
  await startDevServer(port);
  console.log(`Project Anthill → http://localhost:${port}`);
}
