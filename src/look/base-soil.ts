import * as THREE from 'three';
import { TABLE } from '../props';
import { mulberry32 } from '../rand';
import { Noise3, smoothstep } from './noise';
import { patchProcedural, WET_GLSL, wetUniforms } from './procedural';
import type { Base, Ground } from './types';

// The base: a round piece of garden lifted out whole, like a slice of layer cake. Lawn on top; on the cut side, turf
// with roots, dark topsoil, caramel subsoil, a pale band of sand and stony gravel. Alex's pick from the look spike for the
// garden wall.

/** The lawn's top (the table top the diorama stands on) and the bottom of the cut, in turntable space. */
export const SOIL = { top: TABLE.H, bottom: -0.18 };
const TOP = SOIL.top;
const BOTTOM = SOIL.bottom;
const EDGE_DROP = 0.012;

const outerR = (a: number) => 1.0 + 0.007 * Math.sin(3 * a + 1) + 0.005 * Math.sin(5 * a + 2) + 0.003 * Math.sin(11 * a);

const LAWN = /* glsl */ `
vec2 p2 = lp.xz;
float n1 = l_fbm3(vec3(p2 * 2.6, 1.0));
float n2 = l_noise(vec3(p2 * 9.0, 2.0)) + 0.4 * l_noise(vec3(p2 * 23.0, 7.0));
float n3 = l_noise(vec3(p2 * 240.0, 3.0)) * l_aa(240.0, lpx);
float n4 = l_noise(vec3(p2 * 90.0, 5.0)) * l_aa(90.0, lpx);
vec3 g1 = l_srgb(vec3(0.31, 0.48, 0.15));
vec3 g2 = l_srgb(vec3(0.47, 0.62, 0.21));
vec3 g3 = l_srgb(vec3(0.22, 0.4, 0.14));
vec3 col = mix(g1, g2, smoothstep(-0.35, 0.45, n1));
// Clover and thicker tufts: darker, bluer patches.
col = mix(col, g3, smoothstep(0.25, 0.65, n2) * 0.22);
// A few sun-dried, yellower spots.
col = mix(col, l_srgb(vec3(0.66, 0.66, 0.3)), smoothstep(0.35, 0.6, l_noise(vec3(p2 * 6.0, 9.0))) * 0.35);
col *= 0.84 + 0.2 * (0.5 + 0.5 * n3) + 0.06 * n4;
// Bare, trodden soil in front of the bench.
float worn = smoothstep(0.17, 0.05, length((p2 - uWorn) * vec2(0.62, 1.0)) + 0.035 * l_noise(vec3(p2 * 16.0, 4.0)));
vec3 soil = l_srgb(vec3(0.36, 0.25, 0.16)) * (0.85 + 0.3 * (0.5 + 0.5 * n3));
col = mix(col, soil, worn * 0.85);
// Where the lawn rounds over the cut, the blades thin out and soil shows.
float rim = smoothstep(0.955, 0.995, length(p2) / uR);
col = mix(col, l_srgb(vec3(0.26, 0.2, 0.12)), rim * 0.35);
// Puddles where the spray lands: mud with standing water.
float wet = l_wet(lp);
col = mix(col, l_srgb(vec3(0.15, 0.1, 0.06)), wet * 0.9);
l_col = col;
l_rough = mix(0.9, 0.04, smoothstep(0.35, 0.75, wet));
l_h = 0.0009 * n3 * (1.0 - wet) + 0.0004 * n4;
`;

const CUT = /* glsl */ `
float dd = uTop - lp.y;
vec3 cz = vec3(lp.x, 0.0, lp.z);
float b1 = 0.024 + 0.006 * l_noise(cz * 7.0 + 1.0);
float b2 = 0.108 + 0.014 * l_noise(cz * 4.0 + 2.0) + 0.006 * l_noise(cz * 19.0);
float b3 = 0.2 + 0.01 * l_noise(cz * 3.0 + 5.0) + 0.004 * l_noise(cz * 23.0);
float b4 = 0.228 + 0.007 * l_noise(cz * 5.0 + 8.0);
float aaY = max(lpx * 0.7, 0.0012);
float L1 = smoothstep(b1 - aaY, b1 + aaY, dd);
float L2 = smoothstep(b2 - aaY * 2.0, b2 + aaY * 2.0, dd);
float L3 = smoothstep(b3 - aaY, b3 + aaY, dd);
float L4 = smoothstep(b4 - aaY, b4 + aaY, dd);
vec2 cell = l_cells(lp * 85.0);
float crumb = (1.0 - smoothstep(0.1, 0.75, cell.x)) * l_aa(85.0, lpx);
float grain = l_noise(lp * 320.0) * l_aa(320.0, lpx);
float fiberN = l_noise(vec3(lp.x * 140.0, lp.y * 26.0, lp.z * 140.0));
float fiber = smoothstep(0.86, 0.97, 1.0 - abs(fiberN)) * l_aa(140.0, lpx);
vec3 turf = l_srgb(vec3(0.2, 0.15, 0.085));
vec3 top = l_srgb(vec3(0.19, 0.125, 0.075));
vec3 sub = mix(l_srgb(vec3(0.45, 0.31, 0.19)), l_srgb(vec3(0.56, 0.37, 0.21)), smoothstep(0.1, 0.5, l_noise(lp * 24.0 + 3.0)));
vec3 sand = l_srgb(vec3(0.83, 0.7, 0.49));
vec3 grav = l_srgb(vec3(0.4, 0.36, 0.32)) * (0.85 + 0.3 * smoothstep(-0.3, 0.3, l_noise(lp * 60.0)));
vec3 col = mix(turf, top, L1);
col = mix(col, sub, L2);
col = mix(col, sand, L3);
col = mix(col, grav, L4);
// Crumbs: every clod a slightly different shade, lit on top.
col *= 0.82 + 0.3 * crumb + 0.12 * (cell.y - 0.5) * (1.0 - L3 * (1.0 - L4));
col *= 1.0 + 0.1 * grain;
// Fine roots in the turf and topsoil.
col = mix(col, l_srgb(vec3(0.6, 0.48, 0.33)), fiber * (1.0 - L2) * 0.65);
// Moist under the lawn: darker; dry and sandy lower down.
col *= mix(0.85, 1.0, L2);
l_col = col;
l_rough = mix(0.95, 0.85, L3);
l_h = 0.0012 * crumb * (1.0 - L3 * (1.0 - L4)) + 0.0003 * grain + 0.0006 * fiber - 0.0008 * (L1 - L2) * 0.0;
`;

function topGeometry(NR = 56, NS = 360): THREE.BufferGeometry {
  const pos: number[] = [0, TOP, 0];
  for (let i = 1; i <= NR; i++) {
    const f = i / NR;
    for (let j = 0; j < NS; j++) {
      const a = (j / NS) * Math.PI * 2;
      const R = outerR(a);
      // The last few rings round over the edge: lawn draping onto the cut.
      const e = smoothstep(0.93, 1.0, f);
      const r = R * f + 0.004 * e;
      const y = TOP - EDGE_DROP * e * e;
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < NS; j++) idx.push(0, 1 + ((j + 1) % NS), 1 + j);
  for (let i = 1; i < NR; i++) {
    for (let j = 0; j < NS; j++) {
      const a = 1 + (i - 1) * NS + j;
      const b = 1 + (i - 1) * NS + ((j + 1) % NS);
      const c = 1 + i * NS + j;
      const d = 1 + i * NS + ((j + 1) % NS);
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** The cut side: lumpy, the turf bulging out a little at the top and gravel knobbly at the bottom. */
function sideGeometry(NS = 720, NY = 48): THREE.BufferGeometry {
  const n = new Noise3(11);
  const pos: number[] = [];
  const idx: number[] = [];
  const yTop = TOP - EDGE_DROP;
  for (let k = 0; k <= NY; k++) {
    const t = k / NY;
    for (let j = 0; j <= NS; j++) {
      const a = (j / NS) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const y = BOTTOM + (yTop - BOTTOM) * t;
      const dd = TOP - y;
      let d = 0.003 * n.fbm(c * 30, y * 40, s * 30, 3);
      d += 0.0035 * smoothstep(0.05, 0.0, dd);
      d += 0.004 * smoothstep(0.22, 0.26, dd) * (0.5 + 0.5 * n.noise(c * 60, y * 90, s * 60));
      d -= 0.002 * smoothstep(0.19, 0.21, dd) * smoothstep(0.235, 0.22, dd);
      const r = outerR(a) + 0.004 + d;
      pos.push(c * r, y, s * r);
    }
  }
  const cols = NS + 1;
  for (let k = 0; k < NY; k++) {
    for (let j = 0; j < NS; j++) {
      const a = k * cols + j;
      idx.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function bladeGeometry(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1, 1, 4).translate(0, 0.5, 0);
  const p = g.attributes.position;
  const shade = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) * (1 - y * 0.9));
    p.setZ(i, y * y * 0.3);
    // Darker down at the root, where the blades shade each other.
    const k = 0.5 + 0.6 * y;
    shade.set([k, k, k], i * 3);
  }
  g.computeVertexNormals();
  // Normals bent up: a lawn shades as one soft surface, not as thousands of glinting cards.
  const n = g.attributes.normal;
  const v = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) {
    v.set(n.getX(i) * 0.35, 1, n.getZ(i) * 0.35).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  g.setAttribute('color', new THREE.BufferAttribute(shade, 3));
  return g;
}

/** Blade material: both faces keep the up-bent normal (a double-sided material would flip it on the back). */
function bladeMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, side: THREE.DoubleSide, vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n\tnormal = normalize(vNormal);\n\tnonPerturbedNormal = normal;');
  };
  m.customProgramCacheKey = () => 'look-blade-v2';
  return m;
}

/** Grass: a dense fringe leaning out over the cut, and short blades all over the lawn, clear of a wall and of the level's own ground. */
function buildGrass(rnd: () => number, wallZ: number, under: number): THREE.InstancedMesh {
  const mats: THREE.Matrix4[] = [];
  const cols: THREE.Color[] = [];
  const palette = ['#5f8f2a', '#78a436', '#4d7a22', '#93b043', '#6a9a30', '#a3b54c'].map((c) => new THREE.Color(c));
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const add = (x: number, y: number, z: number, lean: number, outward: number, w: number, h: number) => {
    const yaw = rnd() * Math.PI * 2;
    e.set(0, yaw, 0);
    q.setFromEuler(e);
    // Lean: tip the blade toward `outward` (an angle around y) by `lean` radians.
    const axis = new THREE.Vector3(Math.sin(outward), 0, -Math.cos(outward));
    const tilt = new THREE.Quaternion().setFromAxisAngle(axis, lean);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), tilt.multiply(q), new THREE.Vector3(w, h, 0.03));
    mats.push(m);
    cols.push(palette[Math.floor(rnd() * palette.length)].clone().multiplyScalar(0.8 + rnd() * 0.4));
  };
  // Fringe over the edge.
  for (let i = 0; i < 4200; i++) {
    const a = rnd() * Math.PI * 2;
    const R = outerR(a);
    const r = R - 0.03 + rnd() * 0.036;
    const f = r / R;
    const y = TOP - EDGE_DROP * smoothstep(0.93, 1.0, f) ** 2 - 0.002;
    add(Math.cos(a) * r, y, Math.sin(a) * r, 0.35 + rnd() * 0.75, a, 0.005 + rnd() * 0.004, 0.018 + rnd() * 0.03);
  }
  // Lawn.
  for (let i = 0; i < 17000; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * 0.95;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if ((Math.abs(z - wallZ) < 0.09 && Math.abs(x) < 0.84) || r < under) continue;
    add(x, TOP - 0.001, z, (rnd() - 0.5) * 0.7, rnd() * Math.PI * 2, 0.0028 + rnd() * 0.003, 0.009 + rnd() * 0.015);
  }
  const mesh = new THREE.InstancedMesh(bladeGeometry(), bladeMaterial(), mats.length);
  mats.forEach((m, i) => {
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, cols[i]);
  });
  // Blades this small would only sprinkle dark specks of shadow over the lawn.
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

/** Pebbles poking out of the cut: mostly in the gravel at the bottom, a few higher up. */
function buildPebbles(rnd: () => number): THREE.InstancedMesh {
  const palette = ['#8e8a84', '#b3a58e', '#8a6a55', '#5a5651', '#a39c92', '#c2b49b'].map((c) => new THREE.Color(c));
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62 }), 230);
  const e = new THREE.Euler();
  const q = new THREE.Quaternion();
  for (let i = 0; i < mesh.count; i++) {
    const a = rnd() * Math.PI * 2;
    const layer = rnd();
    const dd = layer < 0.72 ? 0.235 + rnd() * 0.06 : layer < 0.95 ? 0.12 + rnd() * 0.08 : 0.04 + rnd() * 0.06;
    const s = (layer < 0.72 ? 0.008 + rnd() * 0.016 : 0.005 + rnd() * 0.01) * (rnd() < 0.08 ? 1.8 : 1);
    const r = outerR(a) + 0.004 - s * 0.35;
    e.set(rnd() * 3, rnd() * 3, rnd() * 3);
    q.setFromEuler(e);
    mesh.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * r, TOP - dd, Math.sin(a) * r), q, new THREE.Vector3(s * (1.1 + rnd() * 0.4), s * (0.7 + rnd() * 0.3), s)));
    mesh.setColorAt(i, palette[Math.floor(rnd() * palette.length)].clone().multiplyScalar(0.8 + rnd() * 0.35));
  }
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Roots showing on the cut, hanging down from the turf. */
function buildRoots(rnd: () => number): THREE.Mesh {
  const geos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 46; i++) {
    const a0 = rnd() * Math.PI * 2;
    const len = 0.03 + rnd() * rnd() * 0.12;
    const pts: THREE.Vector3[] = [];
    let a = a0;
    for (let k = 0; k <= 5; k++) {
      const t = k / 5;
      a += (rnd() - 0.5) * 0.012;
      const r = outerR(a) + 0.0045 + 0.0015 * Math.sin(t * 5 + i);
      pts.push(new THREE.Vector3(Math.cos(a) * r, TOP - 0.008 - t * len, Math.sin(a) * r));
    }
    geos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.0012 + rnd() * 0.0018, 5));
  }
  const merged = mergeGeometries(geos);
  const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ color: '#9c8160', roughness: 0.8 }));
  mesh.castShadow = true;
  return mesh;
}

/** Tiny daisies in the lawn, in front of the wall and outside the level's own ground. */
function buildDaisies(rnd: () => number, wallZ: number, under: number): THREE.Group {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  for (let i = 0; i <= 64; i++) {
    const t = (i / 64) * Math.PI * 2;
    const r = 0.55 + 0.45 * Math.abs(Math.cos(t * 5));
    if (i === 0) shape.moveTo(Math.cos(t) * r, Math.sin(t) * r);
    else shape.lineTo(Math.cos(t) * r, Math.sin(t) * r);
  }
  // They grow between r0 and 0.9 from the axis: as many as the lawn there has room for.
  const r0 = Math.max(0.3, under + 0.02);
  const count = Math.max(0, Math.round((44 * (0.81 - r0 * r0)) / 0.72));
  const petals = new THREE.InstancedMesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#fffaf0', roughness: 0.6, side: THREE.DoubleSide }), count);
  const hearts = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 6), new THREE.MeshStandardMaterial({ color: '#f5c02a', roughness: 0.6 }), count);
  const q = new THREE.Quaternion();
  for (let i = 0; i < petals.count; i++) {
    let x = 0;
    let z = 0;
    do {
      const a = rnd() * Math.PI * 2;
      const r = r0 + Math.sqrt(rnd()) * (0.9 - r0);
      x = Math.cos(a) * r;
      z = Math.sin(a) * r;
    } while (z < wallZ + 0.15 && Math.abs(x) < 0.9);
    const s = 0.009 + rnd() * 0.006;
    const y = TOP + 0.012 + rnd() * 0.008;
    q.setFromEuler(new THREE.Euler((rnd() - 0.5) * 0.5, rnd() * 6, (rnd() - 0.5) * 0.5));
    petals.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s)));
    hearts.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x, y + 0.0015, z), q, new THREE.Vector3(s * 0.32, s * 0.2, s * 0.32)));
  }
  petals.castShadow = true;
  hearts.castShadow = true;
  g.add(petals, hearts);
  return g;
}

function mergeGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  let off = 0;
  for (const g of geos) {
    const ng = g.index ? g : g;
    const p = ng.attributes.position;
    const n = ng.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nrm.push(n.getX(i), n.getY(i), n.getZ(i));
    }
    const ix = ng.index;
    if (ix) for (let i = 0; i < ix.count; i++) idx.push(ix.getX(i) + off);
    off += p.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setIndex(idx);
  return out;
}

/** No wall: the lawn grows everywhere. */
const NO_WALL = -5;
/** Nowhere: no one has worn the lawn bare. */
const NOWHERE = new THREE.Vector2(9, 9);

export function buildSoilBase(ground: Ground): Base {
  const wallZ = ground.wallZ ?? NO_WALL;
  const worn = ground.worn ?? NOWHERE;
  const under = ground.under ?? 0;
  const rnd = mulberry32(4242);
  const g = new THREE.Group();
  const lawn = patchProcedural(new THREE.MeshStandardMaterial({ roughness: 0.9 }), {
    key: 'look-soil-lawn-v2',
    uniforms: { uWorn: { value: worn }, uR: { value: 1.0 }, ...wetUniforms(ground.wet) },
    pars: `uniform vec2 uWorn;\nuniform float uR;\n${WET_GLSL}`,
    surface: LAWN,
  });
  const top = new THREE.Mesh(topGeometry(), lawn);
  top.receiveShadow = true;
  top.castShadow = true;
  g.add(top);
  const cut = patchProcedural(new THREE.MeshStandardMaterial({ roughness: 0.95 }), {
    key: 'look-soil-cut-v2',
    uniforms: { uTop: { value: TOP } },
    pars: 'uniform float uTop;',
    surface: CUT,
  });
  const side = new THREE.Mesh(sideGeometry(), cut);
  side.castShadow = true;
  side.receiveShadow = true;
  g.add(side, buildPebbles(rnd), buildRoots(rnd), buildGrass(rnd, wallZ, under), buildDaisies(rnd, wallZ, under));
  return { group: g, bottom: BOTTOM };
}
