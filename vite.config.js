import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const MEDIA_DIR = path.resolve(here, '../../media/007-wash-game');

// three's DRACOLoader names its default decoder files with new URL(..., import.meta.url), so every build copied all
// five of them (1.3 MB) into dist/assets, though the game always loads the one in public/draco (setDecoderPath).
// Build only: the defaults point at public/draco instead, and dist keeps a single decoder.
let base = '/';
const dracoFromPublic = {
  name: 'draco-from-public',
  apply: 'build',
  enforce: 'pre',
  configResolved(config) {
    base = config.base;
  },
  transform(code, id) {
    if (!id.replaceAll('\\', '/').endsWith('/three/examples/jsm/loaders/DRACOLoader.js')) return null;
    const out = code.replace(
      /new URL\(\s*'\.\.\/libs\/draco\/(?:gltf\/)?([\w.]+)',\s*import\.meta\.url\s*\)\.toString\(\)/g,
      (_, file) => JSON.stringify(`${base}draco/${file}`),
    );
    if (out === code) this.warn('DRACOLoader no longer names its decoder files as expected: dist copies them again');
    return { code: out, map: null };
  },
};

// Dev-only helper: the page POSTs a PNG data URL to /__shot and it lands in media/007-wash-game/<dir>/.
export default defineConfig({
  server: { port: 5199, strictPort: true },
  plugins: [dracoFromPublic, {
    name: 'save-shot',
    configureServer(server) {
      server.middlewares.use('/__shot', (req, res) => {
        if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
        // Only the game's own page may save: any other site open in the browser could POST here too.
        if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) { res.statusCode = 403; res.end('cross-origin'); return; }
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          try {
            const { name, data, dir = 'look-test' } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const file = path.basename(String(name)).replace(/[^\w.-]/g, '_');
            if (!file.endsWith('.png')) throw new Error('png only');
            // A plain folder name; dots only between words (m2.5), so never '..'.
            if (!/^[\w-]+(?:\.[\w-]+)*$/.test(String(dir))) throw new Error('bad dir');
            const out = path.join(MEDIA_DIR, String(dir));
            fs.mkdirSync(out, { recursive: true });
            fs.writeFileSync(path.join(out, file), Buffer.from(String(data).split(',')[1], 'base64'));
            res.end('saved ' + path.join(String(dir), file));
          } catch (e) { res.statusCode = 400; res.end(String(e)); }
        });
      });
    },
  }],
});
