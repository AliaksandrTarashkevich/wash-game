/**
 * The loading screen (#loading in index.html): the title screen's name, and a pill where its call to action goes, a
 * drop bobbing in it. Plain HTML, so it is there from the page's first paint, before any script runs, and covers
 * building the levels and the first frame's shaders (src/shelf/warm.ts): on a player's first visit, seconds. Its drop
 * keeps bobbing through the long tasks meanwhile (a CSS animation, which runs off the page's thread).
 *
 * It goes at the game's first frame: the title screen fades in under it, then it fades out (index.html), and leaves
 * the page. The rest of the warm-up waits for that (gone): on a first visit its fade, drawn while shaders compile,
 * held every frame up for a second. Its words stay in step with GAME_TITLE and WAIT_HINT (loading.test.ts).
 */

/** How long after the first frame the loading screen leaves the page: it has faded out by then (index.html). */
export const LOADING_GONE_MS = 800;

export class LoadingScreen {
  /** Resolves once the loading screen has left the page, or at the first frame if the page has none. */
  readonly gone: Promise<void>;
  private leave!: () => void;

  constructor(private readonly doc: Pick<Document, 'getElementById'> = document) {
    this.gone = new Promise((r) => (this.leave = r));
  }

  /** The game's first frame is drawn: the loading screen fades out, then leaves the page. */
  hide(): void {
    const el = this.doc.getElementById('loading');
    if (!el) {
      this.leave();
      return;
    }
    if (el.classList.contains('off')) return;
    el.classList.add('off');
    setTimeout(() => {
      el.remove();
      this.leave();
    }, LOADING_GONE_MS);
  }
}
