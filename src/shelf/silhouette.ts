import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { SilhouetteShape } from './spots';

/**
 * The dark figure in the place of a level not built yet: what is coming, as a shadow of itself on a round base like
 * the figurines' own, in meters at the shelf's size. Made of a few rounded shapes, so it reads at a glance and says
 * nothing more. Its base's underside is at y = 0.
 */
export function buildSilhouette(shape: SilhouetteShape, material: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const add = (geometry: THREE.BufferGeometry, x: number, y: number, z: number, opts: { s?: [number, number, number]; r?: [number, number, number] } = {}) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    if (opts.s) m.scale.set(...opts.s);
    if (opts.r) m.rotation.set(...opts.r);
    g.add(m);
    return m;
  };
  // The base: a round slab, a touch narrower at its foot.
  add(new THREE.CylinderGeometry(BASE.r, BASE.r * 1.03, BASE.h, 48), 0, BASE.h / 2, 0);
  const top = BASE.h;
  const shapes: Partial<Record<SilhouetteShape, (add: Add, top: number) => void>> = { dog, dishes, car, gnome, fountain, chest, robot };
  const build = shapes[shape];
  if (build) build(add, top);
  else add(new THREE.SphereGeometry(0.17, 32, 20), 0, top + 0.1, 0, { s: [1.2, 0.75, 1] });
  return g;
}

/** How each silhouette stands on its plank: turned so its shape reads best. */
export const SILHOUETTE_YAW: Partial<Record<SilhouetteShape, number>> = {
  dog: 0.35,
  dishes: -0.3,
  car: 0.55,
  gnome: 0.3,
  chest: 0.35,
  robot: -0.3,
};

/** The round base under a silhouette. */
export const BASE = { r: 0.31, h: 0.07 };

type Add = (
  geometry: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  opts?: { s?: [number, number, number]; r?: [number, number, number] },
) => THREE.Mesh;

const ball = (r: number) => new THREE.SphereGeometry(r, 28, 18);
const capsule = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 8, 20);

/** A dog sitting up, turned a little toward the middle of the shelf, its tail curled round its paws. */
function dog(add: Add, top: number): void {
  const y = (v: number) => top + v;
  // Haunches and the belly between them.
  add(ball(0.1), -0.075, y(0.085), -0.05, { s: [0.9, 0.85, 1.15] });
  add(ball(0.1), 0.075, y(0.085), -0.05, { s: [0.9, 0.85, 1.15] });
  add(ball(0.11), 0, y(0.11), -0.04, { s: [1, 0.9, 1.1] });
  // The chest, leaning back from the front paws up to the neck.
  add(capsule(0.085, 0.15), 0, y(0.24), 0.0, { r: [-0.35, 0, 0] });
  // The head, the muzzle and the nose.
  add(ball(0.072), 0, y(0.41), 0.045);
  add(capsule(0.036, 0.05), 0, y(0.392), 0.115, { r: [Math.PI / 2 - 0.12, 0, 0] });
  add(ball(0.016), 0, y(0.405), 0.165);
  // Floppy ears.
  for (const s of [-1, 1]) add(ball(0.045), s * 0.068, y(0.385), 0.03, { s: [0.38, 1.15, 0.85], r: [0.1, 0, s * 0.28] });
  // Front legs and their paws.
  for (const s of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.024, 0.027, 0.19, 14), s * 0.042, y(0.105), 0.075);
    add(ball(0.03), s * 0.044, y(0.016), 0.098, { s: [1, 0.6, 1.25] });
  }
  // Hind paws, peeking out in front of the haunches.
  for (const s of [-1, 1]) add(ball(0.032), s * 0.115, y(0.018), 0.035, { s: [1, 0.6, 1.4] });
  // The tail, curled round on the base.
  const curl = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.02, y(0.06), -0.15),
    new THREE.Vector3(0.12, y(0.03), -0.14),
    new THREE.Vector3(0.18, y(0.02), -0.04),
    new THREE.Vector3(0.16, y(0.02), 0.06),
  ]);
  add(new THREE.TubeGeometry(curl, 24, 0.022, 10, false), 0, 0, 0);
  add(ball(0.022), 0.16, y(0.02), 0.06);
}

/** A pile of plates with a bowl on top, a mug beside them and a saucepan behind. */
function dishes(add: Add, top: number): void {
  const plate = (r: number) =>
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(r * 0.62, 0),
        new THREE.Vector2(r * 0.68, 0.006),
        new THREE.Vector2(r, 0.016),
        new THREE.Vector2(r * 1.02, 0.02),
        new THREE.Vector2(r * 0.97, 0.021),
        new THREE.Vector2(r * 0.6, 0.009),
        new THREE.Vector2(0, 0.009),
      ],
      40,
    );
  // The plates, each a little off the one under it.
  const offsets = [
    [0.0, 0.0, 0.0],
    [0.012, 0.006, 0.05],
    [-0.01, -0.004, -0.04],
    [0.008, 0.01, 0.08],
    [-0.006, 0.0, -0.03],
  ];
  offsets.forEach(([dx, dz, tilt], i) => add(plate(0.15), -0.04 + dx, top + i * 0.021, 0.02 + dz, { r: [tilt * 0.3, i, tilt] }));
  // A bowl tipped on top of them.
  const bowl = new THREE.LatheGeometry(
    Array.from({ length: 12 }, (_, i) => {
      const a = (i / 11) * (Math.PI / 2);
      return new THREE.Vector2(Math.sin(a) * 0.085 + (i === 0 ? 0 : 0.0), 0.06 - Math.cos(a) * 0.06);
    }),
    32,
  );
  add(bowl, -0.03, top + 5 * 0.021 + 0.004, 0.03, { r: [0.25, 0, -0.15] });
  // The mug, with its handle.
  add(new THREE.CylinderGeometry(0.048, 0.044, 0.1, 28), 0.17, top + 0.05, 0.1);
  add(new THREE.TorusGeometry(0.03, 0.01, 10, 20), 0.222, top + 0.055, 0.1, { r: [0, 0, Math.PI / 2], s: [1, 1, 1] });
  // The saucepan behind, its long handle out to the side.
  add(new THREE.CylinderGeometry(0.1, 0.095, 0.1, 32), 0.08, top + 0.05, -0.15);
  add(new THREE.BoxGeometry(0.16, 0.018, 0.03), 0.24, top + 0.085, -0.19, { r: [0, 0.35, 0.12] });
  // A spoon leaning in the pan.
  add(capsule(0.008, 0.2), 0.05, top + 0.15, -0.16, { r: [0.5, 0, -0.35] });
}

/** A rounded box: the car's body, the chest, the robot. */
const block = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 3, r);

/** A toy car: a round-edged body on four fat wheels, the cabin set back, two headlamps. */
function car(add: Add, top: number): void {
  const wheel = 0.064;
  for (const x of [-0.13, 0.13]) {
    for (const z of [-0.1, 0.1]) add(new THREE.CylinderGeometry(wheel, wheel, 0.05, 24), x, top + wheel, z, { r: [Math.PI / 2, 0, 0] });
  }
  add(block(0.42, 0.1, 0.19, 0.035), 0, top + 0.1, 0);
  add(block(0.22, 0.1, 0.17, 0.04), -0.035, top + 0.19, 0);
  for (const z of [-0.055, 0.055]) add(ball(0.019), 0.205, top + 0.11, z);
}

/** A garden gnome: a tall pointed hat, a big beard over a round belly, little feet. */
function gnome(add: Add, top: number): void {
  for (const x of [-0.04, 0.04]) add(ball(0.04), x, top + 0.022, 0.03, { s: [1, 0.6, 1.4] });
  add(new THREE.CylinderGeometry(0.082, 0.1, 0.15, 28), 0, top + 0.105, 0);
  for (const s of [-1, 1]) add(capsule(0.026, 0.07), s * 0.1, top + 0.13, 0.01, { r: [0, 0, s * 0.35] });
  // The beard hangs from the chin over the belly; the head and its round nose over it.
  add(new THREE.ConeGeometry(0.075, 0.14, 28), 0, top + 0.17, 0.045, { r: [Math.PI, 0, 0] });
  add(ball(0.06), 0, top + 0.245, 0);
  add(ball(0.022), 0, top + 0.24, 0.06);
  // The hat, drooping a little to one side.
  add(new THREE.ConeGeometry(0.074, 0.21, 28), 0.012, top + 0.385, -0.005, { r: [-0.12, 0, -0.14] });
}

/** A garden fountain: a wide round basin, a column, a smaller bowl over it and a knob on top. */
function fountain(add: Add, top: number): void {
  const profile = (pts: [number, number][]) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 48);
  add(
    profile([
      [0, 0],
      [0.25, 0],
      [0.27, 0.02],
      [0.265, 0.085],
      [0.248, 0.09],
      [0.238, 0.035],
      [0, 0.035],
    ]),
    0,
    top,
    0,
  );
  add(new THREE.CylinderGeometry(0.034, 0.046, 0.17, 20), 0, top + 0.115, 0);
  add(
    profile([
      [0, 0],
      [0.05, 0],
      [0.13, 0.045],
      [0.135, 0.058],
      [0.122, 0.06],
      [0, 0.03],
    ]),
    0,
    top + 0.19,
    0,
  );
  add(new THREE.CylinderGeometry(0.016, 0.024, 0.08, 14), 0, top + 0.26, 0);
  add(ball(0.03), 0, top + 0.31, 0);
}

/** A treasure chest: a box with a round lid, two bands round it, a lock in front. */
function chest(add: Add, top: number): void {
  const body = 0.15;
  add(block(0.36, body, 0.24, 0.015), 0, top + body / 2, 0);
  // The lid: half a round log lying on the box, its round side up.
  add(new THREE.CylinderGeometry(0.12, 0.12, 0.36, 28, 1, false, 0, Math.PI), 0, top + body, 0, { r: [0, 0, Math.PI / 2] });
  for (const x of [-0.12, 0.12]) {
    add(block(0.03, body + 0.004, 0.248, 0.006), x, top + body / 2, 0);
    add(new THREE.CylinderGeometry(0.125, 0.125, 0.03, 28, 1, false, 0, Math.PI), x, top + body, 0, { r: [0, 0, Math.PI / 2] });
  }
  add(block(0.05, 0.06, 0.02, 0.006), 0, top + body - 0.01, 0.125);
}

/** A little robot: a boxy body and head, arms hanging, an antenna with a ball on top. */
function robot(add: Add, top: number): void {
  for (const x of [-0.05, 0.05]) {
    add(block(0.07, 0.03, 0.1, 0.01), x, top + 0.015, 0.01);
    add(new THREE.CylinderGeometry(0.022, 0.022, 0.08, 14), x, top + 0.07, 0);
  }
  add(block(0.2, 0.18, 0.13, 0.03), 0, top + 0.2, 0);
  for (const s of [-1, 1]) {
    add(capsule(0.022, 0.1), s * 0.126, top + 0.2, 0, { r: [0, 0, s * 0.12] });
    add(ball(0.028), s * 0.136, top + 0.12, 0);
  }
  add(new THREE.CylinderGeometry(0.02, 0.02, 0.03, 14), 0, top + 0.3, 0);
  add(block(0.16, 0.11, 0.12, 0.03), 0, top + 0.36, 0);
  for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.02, 0.02, 0.022, 14), s * 0.09, top + 0.36, 0, { r: [0, 0, Math.PI / 2] });
  add(new THREE.CylinderGeometry(0.006, 0.006, 0.06, 8), 0, top + 0.445, 0);
  add(ball(0.018), 0, top + 0.48, 0);
}
