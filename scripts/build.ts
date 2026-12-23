/**
 * Build estático en dist/: elimina tipos de cada .ts, lo guarda como .js y
 * reescribe los imports. El resultado se sirve desde cualquier hosting estático.
 */
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST = path.join(ROOT, 'dist');

const rewriteImports = (code: string) =>
  code
    .replace(/(from\s+['"]|import\s*\(\s*['"]|import\s+['"])(\.{1,2}\/[^'"]+)\.ts(['"])/g, '$1$2.js$3')
    // Workers (Fase 7): new URL('./x.ts', import.meta.url)
    .replace(/(new\s+URL\(\s*['"])(\.{1,2}\/[^'"]+)\.ts(['"]\s*,\s*import\.meta\.url)/g, '$1$2.js$3');

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

await rm(DIST, { recursive: true, force: true });
let count = 0;
for (const file of await walk(path.join(ROOT, 'src'))) {
  const rel = path.relative(ROOT, file);
  const dest = path.join(DIST, rel);
  await mkdir(path.dirname(dest), { recursive: true });
  if (file.endsWith('.ts')) {
    const js = stripTypeScriptTypes(await readFile(file, 'utf8'), { mode: 'strip' });
    await writeFile(dest.replace(/\.ts$/, '.js'), rewriteImports(js));
    count++;
  } else {
    await cp(file, dest);
  }
}
const html = (await readFile(path.join(ROOT, 'index.html'), 'utf8')).replace('src/ui/main.ts', 'src/ui/main.js');
await writeFile(path.join(DIST, 'index.html'), html);
console.log(`dist/ listo: ${count} módulos`);
