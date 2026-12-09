import type { HubMode } from './shelf/hub';

/** What a press of Esc asks for. */
export type EscapeAction = 'pause' | 'resume' | 'shelf' | null;

/**
 * What Esc does: at the table it pauses the wash, or resumes it; on the end card it puts the diorama on the shelf, as
 * before the pause menu; on the shelf and while a diorama flies, nothing.
 */
export function escapeAction(s: { mode: HubMode; paused: boolean; finale: boolean }): EscapeAction {
  if (s.mode !== 'play') return null;
  if (s.finale) return 'shelf';
  return s.paused ? 'resume' : 'pause';
}

/** Where the sound switch is kept in the browser. */
const SOUND = 'wash-game.sound';

/**
 * The sound switch in the pause menu: all of the game's sound, on unless the player turned it off. Kept in
 * localStorage for the next visit; without storage it still switches for the visit.
 */
export class SoundSwitch {
  private value: boolean;

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null) {
    try {
      this.value = storage?.getItem(SOUND) !== 'off';
    } catch {
      this.value = true;
    }
  }

  get on(): boolean {
    return this.value;
  }

  set(on: boolean): void {
    this.value = on;
    try {
      this.storage?.setItem(SOUND, on ? 'on' : 'off');
    } catch {
      // Full or blocked: it holds for this visit at least.
    }
  }
}
