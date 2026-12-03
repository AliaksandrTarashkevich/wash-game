import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SHOT_DIR = path.resolve(here, '../../media/007-wash-game/look-test');

// Dev-only helper: the page POSTs a PNG data URL to /__shot and it lands in the media folder.
export default defineConfig({
  server: { port: 5199, strictPort: true },
  plugins: [{
    name: 'save-shot',
    configureServer(server) {
      server.middlewares.use('/__shot', (req, res) => {
        if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          try {
            const { name, data } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const file = path.basename(String(name)).replace(/[^\w.-]/g, '_');
            if (!file.endsWith('.png')) throw new Error('png only');
            fs.mkdirSync(SHOT_DIR, { recursive: true });
            fs.writeFileSync(path.join(SHOT_DIR, file), Buffer.from(String(data).split(',')[1], 'base64'));
            res.end('saved ' + file);
          } catch (e) { res.statusCode = 400; res.end(String(e)); }
        });
      });
    },
  }],
});
