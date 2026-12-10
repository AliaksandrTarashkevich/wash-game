#!/usr/bin/env node
/**
 * Headless checks, without the app's browser pane: starts the dev server and a headless Chrome (the installed one,
 * drawing on the real GPU through ANGLE Metal, muted), opens each level and reports what a lane needs to know. Frames
 * run at full speed: none of the hidden pane's 1–2 fps throttling or its 45-second call limit.
 *
 *   npm run check                            every level: it loads, logs no error, draws on the GPU; frame time; a frame
 *   npm run check -- --level pig,cottage     only these levels (their ids)
 *   npm run check -- --eval "__game.view"    also evaluates an expression in each level (await allowed), printed as JSON
 *   npm run check -- --run my-check.mjs      also runs a module's default export: async ({ page, level, shot, log }) => any
 *   npm run check -- --size 2560x1600        the size frames are drawn at (default 1536x1024)
 *   npm run check -- --shots light           frames go to media/007-wash-game/<shots>/ (default: check)
 *   npm run check -- --bench 0               skips the frame-time reading
 *   npm run check -- --json                  prints the results as JSON
 *   npm run check -- --no-slot               takes no GPU slot (the caller holds one)
 *
 * Each run takes one of the two GPU slots (products/.gpu-slot-1|2), waits while both are taken, takes over one nobody
 * has touched for 20 minutes, and gives it back at the end. A fresh browser profile: no saves, never Alex's.
 * Exits with 1 when a level fails to load, logs an error or draws without a GPU.
 */
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MEDIA = path.resolve(ROOT, '../../media/007-wash-game');
const SLOTS = ['.gpu-slot-1', '.gpu-slot-2'].map((s) => path.resolve(ROOT, '..', s));
const STALE_MS = 20 * 60 * 1000;
const LOAD_MS = 120_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (...a) => console.error('[check]', ...a);

function options(argv) {
  const o = { level: null, eval: null, run: null, size: '1536x1024', shots: 'check', bench: true, json: false, slot: true };
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split(/=(.*)/s);
    const value = () => inline ?? argv[++i];
    if (flag === '--level') o.level = value().split(',').filter(Boolean);
    else if (flag === '--eval') o.eval = value();
    else if (flag === '--run') o.run = path.resolve(process.env.INIT_CWD ?? process.cwd(), value());
    else if (flag === '--size') o.size = value();
    else if (flag === '--shots') o.shots = value();
    else if (flag === '--bench') o.bench = value() !== '0';
    else if (flag === '--json') o.json = true;
    else if (flag === '--no-slot') o.slot = false;
    else throw new Error(`unknown option ${argv[i]} (see tools/check.mjs)`);
  }
  if (!/^\d+x\d+$/.test(o.size)) throw new Error('--size takes WIDTHxHEIGHT');
  // A plain folder name under media/007-wash-game, as the dev server's /__shot asks.
  if (!/^[\w-]+(?:\.[\w-]+)*$/.test(o.shots)) throw new Error('--shots takes a plain folder name');
  return o;
}

/** One of the two GPU slots: a folder made with mkdir, so only one session gets it. */
async function takeSlot() {
  for (let waited = 0; ; waited++) {
    for (const slot of SLOTS) {
      try {
        fs.mkdirSync(slot);
        return slot;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
      }
      try {
        // Some sessions hold a slot as a plain file: it counts the same, and goes stale the same.
        const st = fs.statSync(slot);
        if (Date.now() - st.mtimeMs > STALE_MS) {
          if (st.isDirectory()) fs.utimesSync(slot, new Date(), new Date());
          else {
            fs.unlinkSync(slot);
            fs.mkdirSync(slot);
          }
          say(`took over ${path.basename(slot)}, untouched for 20 minutes`);
          return slot;
        }
      } catch {}
    }
    if (waited % 6 === 0) say('both GPU slots are taken: waiting…');
    await sleep(10_000);
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '::1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

async function waitForGame(page) {
  // The first frame waits for a saved level to have had its chance to come back, and for its shaders to build
  // (src/shelf/warm.ts); the loading screen goes soon after (src/shelf/loading.ts), and two frames later the level is on
  // screen.
  await page.waitForFunction(
    () => '__game' in window && (window.__game.startup?.drawn ?? 1) > 0 && !document.getElementById('loading'),
    null,
    { timeout: LOAD_MS },
  );
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function checkLevel(context, base, o, id) {
  const page = await context.newPage();
  const errors = [];
  // Chrome logs a failed request as a bare "Failed to load resource": the response says which one.
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('requestfailed', (r) => errors.push(`${r.url()}: ${r.failure()?.errorText}`));
  page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url().replace(base, '')}`));
  const result = { level: id ?? '(first)', ok: false };
  const t0 = Date.now();
  try {
    await page.goto(`${base}/?${id ? `level=${id}&` : ''}size=${o.size}&mute`, { timeout: LOAD_MS });
    await waitForGame(page);
    result.loadS = +((Date.now() - t0) / 1000).toFixed(1);
    const info = await page.evaluate(async () => {
      const gl = document.createElement('canvas').getContext('webgl2');
      const ext = gl?.getExtension('WEBGL_debug_renderer_info');
      const { LEVELS, levelFor } = await import('/src/levels/index.ts');
      return {
        gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'no WebGL 2',
        id: levelFor(location.search).id,
        all: LEVELS.map((l) => l.id),
      };
    });
    Object.assign(result, { level: info.id, gpu: info.gpu });
    result.levels = info.all;
    if (/SwiftShader|llvmpipe|software|no WebGL/i.test(info.gpu)) errors.push(`no GPU: ${info.gpu}`);
    if (o.bench) {
      result.frameMs = await page.evaluate(() => {
        const g = window.__game;
        g.setQuality(0);
        g.step(5);
        const t = [];
        for (let i = 0; i < 5; i++) t.push(g.bench(20));
        return +t.sort((a, b) => a - b)[2].toFixed(2);
      });
    }
    const dir = path.join(MEDIA, o.shots);
    fs.mkdirSync(dir, { recursive: true });
    const shot = async (name) => {
      const file = path.join(dir, `${path.basename(name, '.png')}.png`);
      await page.screenshot({ path: file });
      return path.relative(path.resolve(MEDIA, '..'), file);
    };
    result.shot = await shot(`check-${result.level}`);
    if (o.eval) result.eval = await page.evaluate(`(async () => (${o.eval}))()`);
    if (o.run) {
      const run = (await import(pathToFileURL(o.run).href)).default;
      result.run = await run({ page, level: result.level, shot, log: (...a) => say(`${result.level}:`, ...a) });
    }
  } catch (e) {
    errors.push(String(e.message ?? e).split('\n')[0]);
  } finally {
    await page.close();
  }
  result.errors = errors;
  result.ok = errors.length === 0;
  return result;
}

function line(r) {
  const parts = [r.level.padEnd(10), r.ok ? 'ok  ' : 'FAIL'];
  if (r.loadS !== undefined) parts.push(`load ${r.loadS} s`);
  if (r.frameMs !== undefined) parts.push(`frame ${r.frameMs} ms`);
  if (r.gpu) parts.push(r.gpu.replace(/^ANGLE \(|\)$/g, ''));
  if (r.shot) parts.push(r.shot);
  let out = parts.join('  ');
  for (const e of r.errors) out += `\n    error: ${e}`;
  if (r.eval !== undefined) out += `\n    eval: ${JSON.stringify(r.eval)}`;
  if (r.run !== undefined) out += `\n    run: ${JSON.stringify(r.run)}`;
  return out;
}

async function main() {
  const o = options(process.argv.slice(2));
  let slot = null;
  let server = null;
  let browser = null;
  const release = () => {
    if (!slot) return;
    try {
      fs.rmdirSync(slot);
    } catch {}
    slot = null;
  };
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, async () => {
      await browser?.close().catch(() => {});
      await server?.close().catch(() => {});
      release();
      process.exit(130);
    });
  }
  try {
    if (o.slot) {
      slot = await takeSlot();
      say(`GPU slot: ${path.basename(slot)}`);
      setInterval(() => slot && fs.utimesSync(slot, new Date(), new Date()), 60_000).unref();
    }
    const port = await freePort();
    server = await createServer({
      root: ROOT,
      configFile: path.join(ROOT, 'vite.config.js'),
      logLevel: 'error',
      clearScreen: false,
      server: { host: '::1', port, strictPort: true, hmr: false },
    });
    await server.listen();
    const base = `http://[::1]:${port}`;
    browser = await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--mute-audio'],
    });
    const [width, height] = o.size.split('x').map(Number);
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
    const results = [];
    const report = (r) => {
      results.push(r);
      if (!o.json) console.log(line(r));
    };
    let todo = o.level;
    if (!todo) {
      // No levels named: the first level (the address names none), then every other level the game lists.
      const first = await checkLevel(context, base, o, null);
      report(first);
      todo = (first.levels ?? []).filter((id) => id !== first.level);
    }
    for (const id of todo) report(await checkLevel(context, base, o, id));
    for (const r of results) delete r.levels;
    if (o.json) console.log(JSON.stringify(results, null, 2));
    process.exitCode = results.every((r) => r.ok) ? 0 : 1;
  } finally {
    await browser?.close().catch(() => {});
    await server?.close().catch(() => {});
    release();
  }
}

main().catch((e) => {
  say(String(e.message ?? e));
  process.exit(1);
});
