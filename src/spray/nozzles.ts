/**
 * The nozzles. The 0° jet is narrow and hits hard: the tool for stubborn spots and moss. The 25° fan is wide and
 * gentle: the tool for big areas. Moss comes off slowly with either, by design: a later nozzle is for it.
 */
export interface Nozzle {
  id: 'jet0' | 'fan25';
  /** The key that picks it, and what the nozzle bar calls it. */
  key: string;
  label: string;
  /** Its cell in public/ui/icons.png (tools/icons.py). */
  icon: number;
  /** The spot on the surface: radius in meters along the stream's up-down, `stretch` times that across it. */
  radius: number;
  stretch: number;
  /** How much harder than the fan it hits at its centre. */
  power: number;
  /** The stream's half-width in meters at the nozzle and where it lands. */
  width: [number, number];
}

export const NOZZLES = {
  jet0: { id: 'jet0', key: '1', label: '0°', icon: 6, radius: 0.018, stretch: 1, power: 2.6, width: [0.004, 0.0055] },
  fan25: { id: 'fan25', key: '2', label: '25°', icon: 7, radius: 0.045, stretch: 1.5, power: 1, width: [0.007, 0.016] },
} satisfies Record<string, Nozzle>;

/** The nozzle bar, left to right. */
export const NOZZLE_BAR: Nozzle[] = [NOZZLES.jet0, NOZZLES.fan25];

/** The nozzle a key picks (KeyboardEvent.key), or null. */
export function nozzleForKey(key: string): Nozzle | null {
  return NOZZLE_BAR.find((n) => n.key === key) ?? null;
}
