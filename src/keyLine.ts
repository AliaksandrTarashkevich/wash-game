/** One chip of the line of keys under the game: the keys (or a gesture), and what they do. */
export interface KeyChip {
  keys: string[];
  label: string;
}

/** How you turn and look at the turntable. A walk level brings its own line (Level.keys). */
export const TURNTABLE_KEYS = 'Q / E: turn · W / S: tilt · two fingers: swipe to turn and tilt, pinch to zoom';

/**
 * Reads a line of keys written as text, "Q / E: turn · W / S: tilt", into chips: the keys before the colon, split at
 * " / ", and what they do after it. Words with no colon stay as they are, with no keys.
 */
export function parseKeys(text: string): KeyChip[] {
  return text
    .split(' · ')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const at = part.indexOf(': ');
      if (at < 0) return { keys: [], label: part };
      return { keys: part.slice(0, at).split(' / ').map((k) => k.trim()), label: part.slice(at + 2) };
    });
}

/** A key shows as a key cap; a gesture ("two fingers") as words. */
export const isGesture = (key: string): boolean => key.includes(' ');

/**
 * The line of keys at the table: the spray and the nozzles, then how you turn and look (`view`: the turntable's or a
 * walk level's own), then the switches, the frame rate (F switches it), and Esc, which pauses. The gestures, for a
 * trackpad or a touch screen, come after the keys.
 */
export function keyLine(view: string, fps: number): KeyChip[] {
  const chips = parseKeys(`Click: spray on / off · Space: hold to spray · 1 / 2: nozzle · ${view} · G: glow · M: water sound · V: water style · B: world · F: ${fps} fps · Esc: pause`);
  const gesture = (c: KeyChip) => c.keys.some(isGesture);
  return [...chips.filter((c) => !gesture(c)), ...chips.filter(gesture)];
}
