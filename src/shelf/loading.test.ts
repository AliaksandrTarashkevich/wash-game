import { afterEach, describe, expect, it, vi } from 'vitest';
import page from '../../index.html?raw';
import { LoadingScreen, LOADING_GONE_MS } from './loading';
import { CALL_TO_ACTION, GAME_TITLE } from './menu';
import { WAIT_HINT } from './warm';

/** A stand-in for the loading screen's element. */
function screen() {
  const classes = new Set<string>();
  const el = { classList: { add: (c: string) => classes.add(c), contains: (c: string) => classes.has(c) }, remove: vi.fn() };
  return { el, classes, doc: { getElementById: (id: string) => (id === 'loading' ? el : null) } as unknown as Document };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('the loading screen', () => {
  it('has the title screen’s name, and says what a held flight says where its call to action goes', () => {
    const loading = page.match(/<div id="loading"[^>]*>([\s\S]*?)\n<\/div>/)?.[1] ?? '';
    expect(loading).toContain(`<h1 class="menu-title">${GAME_TITLE}</h1>`);
    expect(loading).toContain(`<div class="menu-cta"><span class="icon"></span><span class="text">${WAIT_HINT}</span></div>`);
    expect(loading).not.toContain(CALL_TO_ACTION);
  });

  it('fades out at the first frame, then leaves the page, and says so', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const { el, classes, doc } = screen();
    const loading = new LoadingScreen(doc);
    let gone = false;
    void loading.gone.then(() => (gone = true));
    loading.hide();
    expect([...classes]).toEqual(['off']);
    vi.advanceTimersByTime(LOADING_GONE_MS - 1);
    await Promise.resolve();
    expect([el.remove.mock.calls.length, gone]).toEqual([0, false]);
    vi.advanceTimersByTime(1);
    await Promise.resolve();
    expect([el.remove.mock.calls.length, gone]).toEqual([1, true]);
    // Once is enough.
    loading.hide();
    vi.advanceTimersByTime(LOADING_GONE_MS);
    expect(el.remove).toHaveBeenCalledTimes(1);
  });

  it('leaves the page only once its fade is over', () => {
    const css = page.match(/#loading \{[^}]*transition: opacity ([\d.]+)s ease-out ([\d.]+)s;/);
    expect(css).not.toBeNull();
    const [, fade, delay] = css!.map(Number);
    expect((fade + delay) * 1000).toBeLessThan(LOADING_GONE_MS);
  });

  it('with no loading screen on the page, is gone at the first frame', async () => {
    const loading = new LoadingScreen({ getElementById: () => null } as unknown as Document);
    let gone = false;
    void loading.gone.then(() => (gone = true));
    await Promise.resolve();
    expect(gone).toBe(false);
    loading.hide();
    await Promise.resolve();
    expect(gone).toBe(true);
  });
});
