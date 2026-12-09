// The dishes, washed headless from start to end card:
//
//   npm run check -- --level dishes --run tools/checks/dishes.mjs
//
// A sweep of the stream over the plate must wash some of it off; then all six are washed at once, and each must still
// fly in and land, then go straight on to the rack, in order; the rack gleams; the finale ends on the before/after
// card at 100%. Throws (so the check fails) when any of that doesn't happen. Frames: <shots>/dishes-*.png.
//
// The part readings come back from the GPU a frame or two later, on the page's own task queue: every loop here lets
// the page breathe (a zero timeout) between frames, or no reading ever lands and nothing moves on.

export default async ({ page, shot, log }) => {
  const spray = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const settle = async () => {
      for (let i = 0; i < 6; i++) {
        __game.readParts();
        __game.step(1);
        await wait(40);
      }
    };
    await settle();
    const before = __game.parts[0].progress;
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
    await settle();
    return { before: +before.toFixed(3), after: +__game.parts[0].progress.toFixed(3) };
  });
  log('spray', JSON.stringify(spray));
  await shot('dishes-spray');
  if (!(spray.after > spray.before + 0.1)) throw new Error(`the stream washed too little off the plate: ${JSON.stringify(spray)}`);

  const set = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let k = 0; k < 6; k++) __game.snap(k);
    __game.step(2);
    let n = 0;
    let last = '';
    const order = [];
    while (n < 4000) {
      const s = __game.dishes().stage.map((x) => x[0]).join('');
      if (s !== last) order.push(`${n}:${s}`), (last = s);
      if (s === 'aaaaaa') break;
      __game.step(5);
      n += 5;
      if (n % 30 === 0) {
        __game.readParts();
        await wait(0);
      }
    }
    return { n, order, phase: __game.finale?.phase ?? null };
  });
  log('set', JSON.stringify(set));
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
  }
  await page.evaluate(() => {
    __game.gleamAt(0.8);
    __game.step(1, 0);
  });
  await shot('dishes-rack-gleam');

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
  return { spray, frames: set.n, card };
};
