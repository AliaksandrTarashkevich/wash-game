/**
 * The nozzles. The 0° jet is narrow and hits hard: the tool for stubborn spots and moss. The 25° fan is wide and
 * gentle: the tool for big areas. radius: the spot on the surface in meters; power: how much harder than the fan it
 * hits at its centre.
 */
export interface Nozzle {
  id: 'jet0' | 'fan25';
  /** The key that picks it. */
  key: string;
  radius: number;
  power: number;
}

export const NOZZLES: Record<Nozzle['id'], Nozzle> = {
  jet0: { id: 'jet0', key: '1', radius: 0.018, power: 2.6 },
  fan25: { id: 'fan25', key: '2', radius: 0.045, power: 1 },
};
