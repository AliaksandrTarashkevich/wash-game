import { FEEL } from '../feel';

/**
 * The nozzles. The 25° fan sprays an upright strip (FEEL.strip tall, 25 cm unless the address says otherwise), so a
 * sweep sideways scrapes an even track: the tool for big areas. The 0° jet is a narrow round spot that hits hard: the
 * tool for stubborn spots and moss.
 */
export interface Nozzle {
  id: 'jet0' | 'fan25';
  /** The key that picks it, and what the nozzle bar calls it. */
  key: string;
  label: string;
  /** Its cell in public/ui/icons.png (tools/icons.py). */
  icon: number;
  /**
   * Where the water lands, in meters, for water landing square on: `w` across the stream and `h` along the fan,
   * which stands upright. Round: a round spot `w` across.
   */
  spot: { w: number; h: number; round: boolean };
  /** How many of the fan's passes one of its passes is worth (and the same for holding it still). */
  power: number;
  /** The stream's half-width in meters at the nozzle and where it lands; the fan's is its sheet, upright. */
  width: [number, number];
}

export const NOZZLES = {
  jet0: { id: 'jet0', key: '1', label: '0°', icon: 6, spot: { w: 0.02, h: 0.02, round: true }, power: 2.6, width: [0.004, 0.0055] },
  fan25: { id: 'fan25', key: '2', label: '25°', icon: 7, spot: { w: 0.015, h: FEEL.strip, round: false }, power: 1, width: [0.003, FEEL.strip / 2] },
} satisfies Record<string, Nozzle>;

/** The nozzle bar, left to right. */
export const NOZZLE_BAR: Nozzle[] = [NOZZLES.jet0, NOZZLES.fan25];

/** The nozzle a key picks (KeyboardEvent.key), or null. */
export function nozzleForKey(key: string): Nozzle | null {
  return NOZZLE_BAR.find((n) => n.key === key) ?? null;
}
