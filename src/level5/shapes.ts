import * as THREE from 'three';

/**
 * The dishes of level 5, made in code: each is a lathe (a profile turned round its axis) with soft, rounded edges; the
 * mug and the pan carry a handle. Local frame: the axis is +y, the side food sits on (the front) faces +y, and the
 * origin is the middle of the dish's height on its axis. Meters, at the diorama's scale: a dinner plate 0.8 m across,
 * so the fan's 25 cm strip is to a plate what it is to the pig.
 *
 * Both UV sets are one unwrap, in the dish's square: the front and the back are each a disc (the distance along the
 * profile from the middle out to the rim is the radius) and a handle has a strip in a free corner. The dirt mask (uv1)
 * and the painted pattern (uv) share it, so the pattern painter and the dirt rules read the same places.
 */

/** A point of a profile: [radius from the axis, height along it], meters. */
export type P2 = [number, number];

export type DishId = 'plate' | 'bowl' | 'mug' | 'saucer' | 'pan' | 'bigPlate';

/** Where the faces lie in a dish's unwrap square: the front and back discs, and the two free corners for a handle. */
export const UNWRAP = {
  front: { c: [0.29, 0.29] as const, r: 0.285 },
  back: { c: [0.715, 0.715] as const, r: 0.275 },
  /** The lower-right corner: a handle's strip. */
  strip: { x0: 0.61, y0: 0.03, x1: 0.97, y1: 0.39 },
};

export interface DishSpec {
  id: DishId;
  /** Its name in the part list. */
  label: string;
  /**
   * The outline from the front's middle out to the rim and in under the bottom to the back's middle, corners sharp (they
   * get rounded). Heights from the bottom of the foot.
   */
  outline: P2[];
  handle?: 'mug' | 'pan';
}

/** The set, in the order the dishes come to the stand: the big plate with the picture last. */
export const DISHES: DishSpec[] = [
  {
    id: 'plate',
    label: 'Plate',
    outline: [
      [0, 0.028], [0.215, 0.028], [0.27, 0.044], [0.385, 0.066], [0.405, 0.064],
      [0.41, 0.052], [0.385, 0.046], [0.27, 0.025], [0.245, 0.016], [0.243, 0], [0.215, 0], [0.21, 0.012], [0, 0.012],
    ],
  },
  {
    id: 'bowl',
    label: 'Bowl',
    outline: [
      [0, 0.035], [0.1, 0.038], [0.19, 0.075], [0.26, 0.15], [0.295, 0.235], [0.302, 0.268], [0.31, 0.272],
      [0.318, 0.262], [0.312, 0.23], [0.28, 0.14], [0.21, 0.06], [0.14, 0.022], [0.13, 0], [0.105, 0], [0.1, 0.012], [0, 0.015],
    ],
  },
  {
    id: 'mug',
    label: 'Mug',
    outline: [
      [0, 0.03], [0.138, 0.03], [0.153, 0.05], [0.155, 0.405], [0.158, 0.42], [0.168, 0.42],
      [0.172, 0.405], [0.172, 0.05], [0.165, 0.012], [0.15, 0], [0.125, 0], [0.12, 0.008], [0, 0.008],
    ],
    handle: 'mug',
  },
  {
    id: 'saucer',
    label: 'Saucer',
    outline: [
      [0, 0.022], [0.085, 0.022], [0.1, 0.03], [0.2, 0.044], [0.275, 0.063], [0.292, 0.062],
      [0.296, 0.052], [0.27, 0.047], [0.18, 0.026], [0.135, 0.016], [0.132, 0], [0.108, 0], [0.104, 0.011], [0, 0.011],
    ],
  },
  {
    id: 'pan',
    label: 'Small pan',
    outline: [
      [0, 0.014], [0.205, 0.014], [0.23, 0.03], [0.27, 0.095], [0.276, 0.104], [0.284, 0.104],
      [0.288, 0.097], [0.25, 0.026], [0.235, 0.008], [0.215, 0], [0, 0],
    ],
    handle: 'pan',
  },
  {
    id: 'bigPlate',
    label: 'Big plate',
    outline: [
      [0, 0.03], [0.3, 0.03], [0.345, 0.046], [0.452, 0.07], [0.474, 0.068],
      [0.478, 0.055], [0.45, 0.049], [0.33, 0.026], [0.3, 0.017], [0.297, 0], [0.265, 0], [0.26, 0.013], [0, 0.013],
    ],
  },
];

/** Rounds every corner of an open polyline (Chaikin's corner cutting); its two ends stay where they are. */
export function roundCorners(points: P2[], passes = 3): P2[] {
  let p = points.map((q) => [q[0], q[1]] as P2);
  for (let k = 0; k < passes; k++) {
    const out: P2[] = [p[0]];
    for (let i = 0; i + 1 < p.length; i++) {
      const [ax, ay] = p[i];
      const [bx, by] = p[i + 1];
      if (i > 0) out.push([0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by]);
      if (i + 2 < p.length) out.push([0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by]);
    }
    out.push(p[p.length - 1]);
    p = out;
  }
  return p;
}

/** Drops points that lie on a straight run (turning less than `deg` degrees), keeping the ends. */
export function dropStraight(points: P2[], deg = 0.4): P2[] {
  const out: P2[] = [points[0]];
  const lim = Math.cos(THREE.MathUtils.degToRad(deg));
  for (let i = 1; i + 1 < points.length; i++) {
    const a = out[out.length - 1];
    const b = points[i];
    const c = points[i + 1];
    const u = [b[0] - a[0], b[1] - a[1]];
    const v = [c[0] - b[0], c[1] - b[1]];
    const cos = (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]) || 1);
    if (cos < lim) out.push(b);
  }
  out.push(points[points.length - 1]);
  return out;
}

/** A dish's profile after rounding, with where its front ends and how far along it each point lies. */
export interface Profile {
  points: P2[];
  /** The index of the rim's outermost point: the front runs 0…split, the back split…end. */
  split: number;
  /** Arc length from the front's middle to each point. */
  s: number[];
  /** Arc length of the front run and of the back run. */
  front: number;
  back: number;
  /** Its radius at the rim and its height; heights are shifted so the origin is the middle. */
  radius: number;
  height: number;
}

export function profileOf(spec: DishSpec): Profile {
  const raw = dropStraight(roundCorners(spec.outline));
  const ys = raw.map((p) => p[1]);
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const points = raw.map(([r, y]) => [r, y - (lo + hi) / 2] as P2);
  let split = 0;
  points.forEach((p, i) => {
    if (p[0] > points[split][0]) split = i;
  });
  const s = [0];
  for (let i = 1; i < points.length; i++) s.push(s[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return { points, split, s, front: s[split], back: s[s.length - 1] - s[split], radius: points[split][0], height: hi - lo };
}

/** Where a point of a face lands in the unwrap: `rho` 0 in the middle to 1 at the rim, `theta` round the axis. */
export function discUv(face: 'front' | 'back', rho: number, theta: number, out = new THREE.Vector2()): THREE.Vector2 {
  const d = UNWRAP[face];
  // The back is seen from behind: mirrored, so a picture painted on it reads the right way round.
  const sx = face === 'front' ? 1 : -1;
  return out.set(d.c[0] + sx * d.r * rho * Math.cos(theta), d.c[1] + d.r * rho * Math.sin(theta));
}

/**
 * The other way: which face a point of the unwrap is on, and its rho and theta there (null: in neither disc). `slack`
 * lets a point just past a rim count (rho then a little over 1): float32 UVs, or a painter's border.
 */
export function discAt(u: number, v: number, slack = 1e-9): { face: 'front' | 'back'; rho: number; theta: number } | null {
  for (const face of ['front', 'back'] as const) {
    const d = UNWRAP[face];
    const sx = face === 'front' ? 1 : -1;
    const x = (u - d.c[0]) * sx;
    const y = v - d.c[1];
    const rho = Math.hypot(x, y) / d.r;
    if (rho <= 1 + slack) return { face, rho, theta: Math.atan2(y, x) };
  }
  return null;
}

/** Segments round the axis. */
export const AROUND = 72;

/**
 * Turns a profile round the axis: position (r cos θ, y, −r sin θ), so θ runs anticlockwise seen from the front. The
 * rim's ring is doubled, one copy in each disc of the unwrap; the middles of the two faces are single points per ring
 * column (their triangles that would have no area are left out).
 */
export function latheGeometry(p: Profile, around = AROUND): THREE.BufferGeometry {
  const n = p.points.length;
  // Each point's normal in the profile's plane: the left of the way the profile runs (up on the front, out round the rim).
  const n2 = p.points.map((_, i) => {
    const a = p.points[Math.max(0, i - 1)];
    const b = p.points[Math.min(n - 1, i + 1)];
    const t = [b[0] - a[0], b[1] - a[1]];
    const len = Math.hypot(t[0], t[1]) || 1;
    return [-t[1] / len, t[0] / len];
  });
  const rows: { k: number; face: 'front' | 'back' }[] = [];
  for (let k = 0; k <= p.split; k++) rows.push({ k, face: 'front' });
  for (let k = p.split; k < n; k++) rows.push({ k, face: 'back' });
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const t2 = new THREE.Vector2();
  for (const { k, face } of rows) {
    const [r, y] = p.points[k];
    const [nr, ny] = n2[k];
    const rho = face === 'front' ? p.s[k] / p.front : (p.s[n - 1] - p.s[k]) / p.back;
    for (let j = 0; j < around; j++) {
      const th = (2 * Math.PI * j) / around;
      const c = Math.cos(th);
      const sn = Math.sin(th);
      pos.push(r * c, y, -r * sn);
      nrm.push(nr * c, ny, -nr * sn);
      discUv(face, Math.min(1, rho), th, t2);
      uv.push(t2.x, t2.y);
    }
  }
  const index: number[] = [];
  for (let i = 0; i + 1 < rows.length; i++) {
    // The rim's two copies are one ring: no band between them.
    if (rows[i].k === rows[i + 1].k) continue;
    const r0 = p.points[rows[i].k][0];
    const r1 = p.points[rows[i + 1].k][0];
    for (let j = 0; j < around; j++) {
      const a = i * around + j;
      const b = i * around + ((j + 1) % around);
      const c = (i + 1) * around + j;
      const d = (i + 1) * around + ((j + 1) % around);
      if (r0 > 1e-9) index.push(a, c, b);
      if (r1 > 1e-9) index.push(b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('uv1', new THREE.Float32BufferAttribute(uv.slice(), 2));
  g.setIndex(index);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** A closed outline in a plane, anticlockwise, with its outward normals: a tube's cross-section. */
interface Section {
  points: P2[];
  normals: P2[];
}

/** An ellipse `a` across and `b` up (semi-axes), in `steps` points. */
function ellipseSection(a: number, b: number, steps: number): Section {
  const points: P2[] = [];
  const normals: P2[] = [];
  for (let i = 0; i < steps; i++) {
    const t = (2 * Math.PI * i) / steps;
    points.push([a * Math.cos(t), b * Math.sin(t)]);
    const nx = Math.cos(t) / a;
    const ny = Math.sin(t) / b;
    const l = Math.hypot(nx, ny);
    normals.push([nx / l, ny / l]);
  }
  return { points, normals };
}

/** A rectangle `w` across and `h` up with its corners rounded. */
function roundedRectSection(w: number, h: number, passes = 3): Section {
  const x = w / 2;
  const y = h / 2;
  // A closed outline: start mid-side so the cutting has no ends to keep.
  const square: P2[] = [[x, 0], [x, y], [-x, y], [-x, -y], [x, -y], [x, 0]];
  let p = square;
  for (let k = 0; k < passes; k++) {
    const out: P2[] = [];
    for (let i = 0; i + 1 < p.length; i++) {
      const [ax, ay] = p[i];
      const [bx, by] = p[i + 1];
      out.push([0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by], [0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by]);
    }
    out.push(out[0]);
    p = out;
  }
  p.pop();
  const points = dropStraight([...p, p[0]], 0.2).slice(0, -1);
  const m = points.length;
  const normals = points.map((_, i) => {
    const a = points[(i - 1 + m) % m];
    const b = points[(i + 1) % m];
    const t = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(t[0], t[1]) || 1;
    return [t[1] / l, -t[0] / l] as P2;
  });
  return { points, normals };
}

/**
 * One step along a tube's path: the point, the section's two axes there (across, up), and the section's scale. The path
 * runs along up × across. `lean` tilts the normals where the tube narrows: the normal is m·lean[0] + f·(m·q)·lean[1]
 * (m the section's normal, q its point, f the way the path runs), which is the true normal of a section shrinking at
 * lean[1] / lean[0] of its size per meter. Leave it out where the tube keeps its size.
 */
interface PathStep {
  p: THREE.Vector3;
  across: THREE.Vector3;
  up: THREE.Vector3;
  scale: number;
  lean?: [number, number];
}

/**
 * A tube: a section swept along a path, its outside unwrapped into a rect of the square (along the path across the
 * rect, round the section up it). A seam column is doubled so the unwrap doesn't wrap. `capStart`: a flat cap on the
 * first ring, all of it at one point of the unwrap (it is mostly hidden in the wall it meets).
 */
function sweep(path: PathStep[], section: Section, rect: { x0: number; y0: number; x1: number; y1: number }, capStart: boolean): THREE.BufferGeometry {
  const m = section.points.length;
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const q = new THREE.Vector3();
  const nn = new THREE.Vector3();
  const f = new THREE.Vector3();
  // Along the rect by distance along the path, so the steps may bunch up where the tube bends or closes.
  const dist = [0];
  for (let i = 1; i < path.length; i++) dist.push(dist[i - 1] + path[i].p.distanceTo(path[i - 1].p));
  const total = dist[dist.length - 1] || 1;
  path.forEach((st, i) => {
    const u = rect.x0 + ((rect.x1 - rect.x0) * dist[i]) / total;
    const [l0, l1] = st.lean ?? [1, 0];
    f.crossVectors(st.up, st.across).normalize();
    for (let k = 0; k <= m; k++) {
      const [sx, sy] = section.points[k % m];
      const [nx, ny] = section.normals[k % m];
      q.copy(st.p).addScaledVector(st.across, sx * st.scale).addScaledVector(st.up, sy * st.scale);
      nn.copy(st.across).multiplyScalar(nx * l0).addScaledVector(st.up, ny * l0).addScaledVector(f, (nx * sx + ny * sy) * l1).normalize();
      pos.push(q.x, q.y, q.z);
      nrm.push(nn.x, nn.y, nn.z);
      uv.push(u, rect.y0 + ((rect.y1 - rect.y0) * k) / m);
    }
  });
  const index: number[] = [];
  const row = m + 1;
  for (let i = 0; i + 1 < path.length; i++) {
    const s0 = path[i].scale > 1e-9;
    const s1 = path[i + 1].scale > 1e-9;
    for (let k = 0; k < m; k++) {
      const a = i * row + k;
      const b = i * row + k + 1;
      const c = (i + 1) * row + k;
      const d = (i + 1) * row + k + 1;
      if (s0) index.push(a, c, b);
      if (s1) index.push(b, c, d);
    }
  }
  if (capStart) {
    const st = path[0];
    // Back against the way the path runs.
    const back = new THREE.Vector3().crossVectors(st.across, st.up).normalize();
    const centre = pos.length / 3;
    pos.push(st.p.x, st.p.y, st.p.z);
    nrm.push(back.x, back.y, back.z);
    uv.push(rect.x0, rect.y0);
    const first = centre + 1;
    for (let k = 0; k < m; k++) {
      const [sx, sy] = section.points[k];
      q.copy(st.p).addScaledVector(st.across, sx * st.scale).addScaledVector(st.up, sy * st.scale);
      pos.push(q.x, q.y, q.z);
      nrm.push(back.x, back.y, back.z);
      uv.push(rect.x0, rect.y0);
    }
    for (let k = 0; k < m; k++) index.push(centre, first + k, first + ((k + 1) % m));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('uv1', new THREE.Float32BufferAttribute(uv.slice(), 2));
  g.setIndex(index);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** The part of the strip corner a handle `along` × `round` meters takes, at the faces' own uv per meter (smaller if it must). */
function stripRect(along: number, round: number, perMeter: number): { x0: number; y0: number; x1: number; y1: number } {
  const r = UNWRAP.strip;
  const k = Math.min(perMeter, (r.x1 - r.x0) / along, (r.y1 - r.y0) / round);
  return { x0: r.x0, y0: r.y0, x1: r.x0 + along * k, y1: r.y0 + round * k };
}

/**
 * The mug's handle: a flat strap bent round an arc on the +x side, its ends sunk into the wall (`wall`: the outside's
 * radius, `mid`: the height of its middle, in the mug's own frame).
 */
function mugHandle(wall: number, mid: number, perMeter: number): THREE.BufferGeometry {
  const R = 0.1;
  const cx = wall + 0.05;
  const a = 0.0105;
  const b = 0.022;
  const span = THREE.MathUtils.degToRad(124);
  const steps = 36;
  const path: PathStep[] = [];
  for (let i = 0; i <= steps; i++) {
    const phi = -span + (2 * span * i) / steps;
    const out = new THREE.Vector3(Math.cos(phi), Math.sin(phi), 0);
    path.push({ p: new THREE.Vector3(cx + R * out.x, mid + R * out.y, 0), across: out, up: new THREE.Vector3(0, 0, 1), scale: 1 });
  }
  const section = ellipseSection(a, b, 18);
  const along = 2 * span * R;
  const round = Math.PI * (a + b);
  return sweep(path, section, stripRect(along, round, perMeter), false);
}

/**
 * The pan's handle: a rounded bar from the wall out along +x, rising a little, its far end closed in a quarter circle.
 * `at`: the middle of its root, in the pan's own frame; `wall`: the pan's outside radius at a height, which the root's
 * ring is laid onto, so the bar meets the slanted wall with no gap and nothing poking through.
 */
function panHandle(at: P2, wall: (y: number) => number, perMeter: number): THREE.BufferGeometry {
  const len = 0.4;
  const rise = THREE.MathUtils.degToRad(12);
  const dir = new THREE.Vector3(Math.cos(rise), Math.sin(rise), 0);
  const upv = new THREE.Vector3(-Math.sin(rise), Math.cos(rise), 0);
  const side = new THREE.Vector3(0, 0, 1);
  const tip = 0.03;
  const straight = 12;
  const round = 8;
  const path: PathStep[] = [];
  const root = new THREE.Vector3(at[0], at[1], 0);
  for (let i = 0; i <= straight; i++) {
    path.push({ p: root.clone().addScaledVector(dir, ((len - tip) * i) / straight), across: side, up: upv, scale: 1 });
  }
  for (let i = 1; i <= round; i++) {
    const b = (Math.PI / 2) * (i / round);
    path.push({
      p: root.clone().addScaledVector(dir, len - tip + tip * Math.sin(b)),
      across: side,
      up: upv,
      scale: i === round ? 0 : Math.cos(b),
      lean: [Math.cos(b), Math.sin(b) / tip],
    });
  }
  const section = roundedRectSection(0.056, 0.026);
  const g = sweep(path, section, stripRect(len, 2 * (0.056 + 0.026), perMeter), true);
  // The root's ring and the cap: slid along the bar onto the wall, 2 mm inside it.
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const m = section.points.length;
  const onto = (i: number) => {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const target = wall(y) - 0.002;
    const r = Math.hypot(x, z);
    pos.setXYZ(i, x + ((target - r) * x) / Math.max(r, 1e-6), y, z);
  };
  for (let k = 0; k <= m; k++) onto(k);
  for (let i = pos.count - m - 1; i < pos.count; i++) onto(i);
  pos.needsUpdate = true;
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * A wall of a profile at height `y` (in the dish's frame): the radius where the front (the inside) or the back (the
 * outside) crosses that height nearest the rim; null where it doesn't.
 */
export function wallAt(p: Profile, side: 'front' | 'back', y: number): number | null {
  const step = side === 'front' ? -1 : 1;
  for (let i = p.split; i + step >= 0 && i + step < p.points.length; i += step) {
    const [r0, y0] = p.points[i];
    const [r1, y1] = p.points[i + step];
    if ((y - y0) * (y - y1) <= 0 && y0 !== y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return null;
}

/** A dish built: its body, its handle (if any), its profile, and how big it is. */
export interface DishShape {
  spec: DishSpec;
  profile: Profile;
  body: THREE.BufferGeometry;
  handle: THREE.BufferGeometry | null;
}

/** uv per meter of profile on a dish's faces: the discs' radius over the longer run. */
export function facePerMeter(p: Profile): number {
  return Math.min(UNWRAP.front.r / p.front, UNWRAP.back.r / p.back);
}

export function buildDish(spec: DishSpec): DishShape {
  const profile = profileOf(spec);
  const body = latheGeometry(profile);
  const perMeter = facePerMeter(profile);
  const half = profile.height / 2;
  let handle: THREE.BufferGeometry | null = null;
  if (spec.handle === 'mug') handle = mugHandle(0.172, 0.215 - half, perMeter);
  if (spec.handle === 'pan') {
    const y = 0.065 - half;
    handle = panHandle([wallAt(profile, 'back', y)!, y], (h) => wallAt(profile, 'back', h) ?? profile.radius, perMeter);
  }
  return { spec, profile, body, handle };
}
