// The dishes, washed headless from start to end card:
//
//   npm run check -- --level dishes --run tools/checks/dishes.mjs
//
// Each dish is soaped, rests and is rinsed (Level.soap 'each'). The plate goes by hand: a sweep of the foam gun lays
// foam and leaves the dirt; soaped, it rests on the stand; a sweep of the water takes foam and dirt off; only rinsed
// clean does it leave. Then each dish in turn is soaped and rinsed at once (soapSnap): each must fly in and land, rest
// soaped and be rinsed on the stand, and only then go on to the rack, one at a time. The set gathers round the stand
// (the big plate on it) and a gleam passes over it; the finale ends on the before/after card at 100%; "Wash again"
// flies the set back to the pile from the board with fresh soap to do, and the plate comes in again. Throws (so the
// check fails) when any of that doesn't happen. Frames: <shots>/dishes-*.png.
//
// The part readings come back from the GPU a frame or two later, on the page's own task queue: every loop here lets
// the page breathe (a zero timeout) between frames, or no reading ever lands and nothing moves on.

export default async ({ page, shot, log }) => {
  await page.evaluate(() => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    window.__check = {
      wait,
      /** A few readings, a frame apart, so the parts' counts catch up. */
      async read(n = 6) {
        for (let i = 0; i < n; i++) {
          __game.readParts();
          __game.step(1);
          await wait(40);
        }
      },
      /** Frames until `done()` (at most `most`), reading the parts as it goes. */
      async until(done, most = 900) {
        let n = 0;
        while (!done() && n < most) {
          __game.step(2);
          n += 2;
          if (n % 10 === 0) __game.readParts();
          await wait(0);
        }
        return n;
      },
      /** The spray swept across the middle of the dish on the stand, row by row. */
      async sweep() {
        __game.setSpray(true);
        for (let row = 0; row < 6; row++) {
          const z = -0.2 + row * 0.04;
          for (let i = 0; i <= 16; i++) {
            __game.aimAtDish((row % 2 ? 1 : -1) * (-0.32 + i * 0.04), 0.02, z);
            __game.step(2);
            await wait(0);
          }
        }
        __game.setSpray(false);
      },
      /** The plate now: its soap step, its stage, its progress, and its dirt summed over points on the sweep's path. */
      plate() {
        let dirt = 0;
        for (let i = 0; i < 9; i++)
          for (const z of [-0.18, -0.1, -0.02]) dirt += __game.dirtAtDish(0, -0.28 + i * 0.07, 0.02, z).slice(0, 3).reduce((a, b) => a + b, 0);
        return { step: __game.soapSteps()[0], stage: __game.dishes().stage[0], progress: +__game.parts[0].progress.toFixed(3), dirt: +dirt.toFixed(3) };
      },
    };
  });
  const plate = (fn) => page.evaluate(fn);

  // The plate by hand: foam over the dirt, a rest, then the rinse.
  const start = await plate(async () => {
    await __check.read();
    return __check.plate();
  });
  await shot('dishes-soap-0-dirty');
  const soaping = await plate(async () => {
    await __check.sweep();
    await __check.read();
    return __check.plate();
  });
  await shot('dishes-soap-1-sweep');
  log('soap sweep', JSON.stringify({ start, soaping }));
  if (start.step !== 'soap') throw new Error(`the plate doesn't start with its soap: ${JSON.stringify(start)}`);
  if (!(start.dirt > 1)) throw new Error(`no dirt on the sweep's path to watch: ${JSON.stringify(start)}`);
  if (!(soaping.progress > start.progress + 0.03)) throw new Error(`the foam gun laid too little foam: ${JSON.stringify({ start, soaping })}`);
  if (Math.abs(soaping.dirt - start.dirt) > 0.02 * start.dirt + 0.01) throw new Error(`the foam gun washed dirt off: ${JSON.stringify({ start, soaping })}`);
  if (soaping.stage !== 'play') throw new Error(`the plate left while soaping: ${JSON.stringify(soaping)}`);

  const soaped = await plate(async () => {
    __game.soapSnap(0);
    await __check.until(() => __game.soapSteps()[0] !== 'soap', 300);
    __game.step(10);
    return __check.plate();
  });
  await shot('dishes-soap-2-soaped');
  if (soaped.step !== 'switch' || soaped.stage !== 'play') throw new Error(`the soaped plate doesn't rest on the stand: ${JSON.stringify(soaped)}`);
  const rinsing = await plate(async () => {
    await __check.until(() => __game.soapSteps()[0] !== 'switch', 300);
    const rested = __check.plate();
    await __check.sweep();
    await __check.read();
    return { rested, swept: __check.plate() };
  });
  await shot('dishes-soap-3-rinse');
  log('rinse sweep', JSON.stringify(rinsing));
  if (rinsing.rested.step !== 'rinse' || rinsing.rested.stage !== 'play') throw new Error(`the plate didn't rest, then wait to be rinsed: ${JSON.stringify(rinsing)}`);
  if (!(rinsing.swept.progress > rinsing.rested.progress + 0.03)) throw new Error(`the rinse took too little off: ${JSON.stringify(rinsing)}`);
  if (!(rinsing.swept.dirt < 0.7 * start.dirt)) throw new Error(`the rinse left the dirt on: ${JSON.stringify({ start, rinsing })}`);
  if (rinsing.swept.stage !== 'play') throw new Error(`the plate left before it was rinsed clean: ${JSON.stringify(rinsing)}`);
  const rinsed = await plate(async () => {
    __game.soapSnap(0);
    await __check.until(() => __game.dishes().stage[0] !== 'play', 300);
    return __check.plate();
  });
  await shot('dishes-soap-4-rinsed');
  if (rinsed.step !== 'done' || rinsed.stage !== 'clean') throw new Error(`the rinsed plate isn't clean and on its way: ${JSON.stringify(rinsed)}`);

  // The rest of the set, each soaped and rinsed at once when it stands on the stand. The rinse is snapped only once a
  // reading has seen it begin: a part with nothing left to rinse when its rinse is first read counts as clean without
  // a chime (soap/each.ts), so its dish would never leave. A player can't rinse a dish in the quarter second before.
  const set = await page.evaluate(async () => {
    let n = 0;
    let last = '';
    const order = [];
    /** Each dish's soap step and stage, every time either changes: what the dish went through. */
    const went = Array.from({ length: 6 }, () => []);
    let rinsing = -1;
    let rinseSince = 0;
    while (n < 8000) {
      const d = __game.dishes();
      const steps = __game.soapSteps();
      const s = d.stage.map((x) => x[0]).join('');
      if (s !== last) order.push(`${n}:${s}`), (last = s);
      steps.forEach((step, k) => {
        const tag = `${step}/${d.stage[k]}`;
        if (went[k][went[k].length - 1] !== tag) went[k].push(tag);
      });
      if (s === 'aaaaaa') break;
      const k = d.current;
      if (k !== null && d.stage[k] === 'play') {
        if (steps[k] === 'rinse' && rinsing !== k) (rinsing = k), (rinseSince = n);
        if (n % 30 === 0 && (steps[k] === 'soap' || (steps[k] === 'rinse' && n - rinseSince >= 60))) __game.soapSnap(k);
      }
      __game.step(2);
      n += 2;
      if (n % 10 === 0) __game.readParts();
      await __check.wait(0);
    }
    return { n, order, went, phase: __game.finale?.phase ?? null };
  });
  log('set', JSON.stringify({ n: set.n, order: set.order, phase: set.phase }));
  const stages = set.order.map((o) => o.split(':')[1]);
  const final = stages[stages.length - 1];
  if (final !== 'aaaaaa') throw new Error(`the set never all reached the rack: ${set.order.join(' ')}`);
  for (let k = 0; k < 6; k++) {
    const cameIn = stages.findIndex((s) => s[k] === 'i');
    const onToRack = stages.findIndex((s) => s[k] === 'c' || s[k] === 'o');
    // The plate starts on the stand; every other dish flies in first, and lands before it leaves.
    if (k > 0 && (cameIn < 0 || onToRack < cameIn)) throw new Error(`dish ${k} didn't fly in, then on: ${set.order.join(' ')}`);
    // One at a time: no dish leaves the pile before the one before it is on its way.
    if (k > 0 && cameIn >= 0 && !['o', 'a'].includes(stages[cameIn][k - 1]))
      throw new Error(`dish ${k} came in before dish ${k - 1} left: ${set.order.join(' ')}`);
    if (k === 0) continue;
    // Soaped, rested and rinsed on the stand, in that order; off the stand only once its soap is done.
    const went = set.went[k];
    const at = (tag) => went.indexOf(tag);
    if (!(at('soap/play') >= 0 && at('switch/play') > at('soap/play') && at('rinse/play') > at('switch/play')))
      throw new Error(`dish ${k} wasn't soaped, rested and rinsed on the stand: ${went.join(' ')}`);
    const left = went.find((t) => /\/(clean|out|away)$/.test(t) && !t.startsWith('done/'));
    if (left) throw new Error(`dish ${k} left the stand before it was rinsed clean (${left}): ${went.join(' ')}`);
  }
  log('dish 3 went', set.went[3].join(' '));

  // The gather: every dish leaves the rack and lands over the board, the big plate (the last) on the stand.
  const BIG = 5;
  const gatherUntil = (done, most) =>
    page.evaluate(
      async ({ done, most }) => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const met = new Function('d', `return ${done};`);
        let n = 0;
        while (!met(__game.dishes()) && n < most) {
          __game.step(2);
          n += 2;
          await wait(0);
        }
        return { n, ...__game.dishes() };
      },
      { done, most },
    );
  await gatherUntil('d.gather >= 1.5', 600);
  await shot('dishes-gathering');
  const shown = await gatherUntil('d.gathered', 900);
  log('gathered', JSON.stringify({ n: shown.n, gather: shown.gather, at: shown.at }));
  if (!shown.gathered) throw new Error(`the set never gathered round the stand: ${JSON.stringify(shown)}`);
  shown.at.forEach((p, k) => {
    if (!p || Math.hypot(p[0], p[2]) > 1.0 || p[1] < 0.12) throw new Error(`dish ${k} isn't over the board at the end: ${p}`);
  });
  if (Math.hypot(shown.at[BIG][0], shown.at[BIG][2]) > 0.05) throw new Error(`the big plate isn't on the stand: ${shown.at[BIG]}`);
  await page.evaluate(() => {
    __game.gleamAt(0.8);
    __game.step(1, 0);
  });
  await shot('dishes-gleam');

  const card = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    let n = 0;
    while (__game.finale?.phase !== 'compare' && n < 3000) {
      __game.step(10);
      n += 10;
      await wait(0);
    }
    __game.step(60);
    return { n, phase: __game.finale?.phase ?? null, percent: __game.percent };
  });
  await shot('dishes-card');
  if (card.phase !== 'compare' || card.percent < 100) throw new Error(`no end card at 100%: ${JSON.stringify(card)}`);

  // Wash again: the set flies back to the pile from where it shows (no jump to the rack first), then the plate comes in.
  const leaving = await page.evaluate(() => {
    const before = __game.dishes().at;
    __game.washAgain();
    __game.step(4);
    return { before, flying: __game.dishes() };
  });
  await shot('dishes-again-flying');
  const again = await page.evaluate(async (leaving) => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const { before, flying } = leaving;
    let n = 4;
    while (__game.dishes().stage.join() !== 'play,waiting,waiting,waiting,waiting,waiting' && n < 1500) {
      __game.step(5);
      n += 5;
      if (n % 30 === 0) {
        __game.readParts();
        await wait(0);
      }
    }
    return { before, flying, n, after: __game.dishes(), steps: __game.soapSteps() };
  }, leaving);
  log('again', JSON.stringify({ n: again.n, flying: again.flying.stage, after: again.after.stage }));
  again.flying.at.forEach((p, k) => {
    const d = p && again.before[k] ? Math.hypot(...p.map((v, i) => v - again.before[k][i])) : Infinity;
    if (d > 0.3) throw new Error(`dish ${k} jumped when the set went back: ${again.before[k]} → ${p}`);
  });
  // The new dirt waits until each dish is home: none shows on the set flying back, all of it once they're in the pile.
  if (again.flying.dirtShows.some((v) => v > 0)) throw new Error(`the new dirt shows on the set flying home: ${again.flying.dirtShows}`);
  if (again.after.dirtShows.some((v) => v < 1)) throw new Error(`the new dirt didn't come back: ${again.after.dirtShows}`);
  if (again.after.stage[0] !== 'play') throw new Error(`the plate didn't come in again: ${JSON.stringify(again.after.stage)}`);
  if (again.steps.some((step) => step !== 'soap')) throw new Error(`"Wash again" didn't bring the soap back: ${JSON.stringify(again.steps)}`);
  await shot('dishes-again');
  return { soap: { start, soaping, soaped, rinsing, rinsed }, frames: set.n, gathered: shown.n, card, again: again.n };
};
