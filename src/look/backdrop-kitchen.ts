import * as THREE from 'three';
import { mulberry32 } from '../rand';
import { contactShadowTexture } from '../textures';
import { buildWindowBackdrop } from './backdrop-window';
import { patchProcedural } from './procedural';
import type { Backdrop } from './types';

// The world of the dishes level, "a kitchen counter by the window": the same window, wall and garden view as the
// desk the other levels stand on, but the desk is a tiled kitchen counter. On it, left of the turntable, the dirty
// dishes wait on a tea towel; behind them a white enamel basin of soapy water under a tap, a bottle of washing-up
// liquid and a sponge; right of the turntable a wooden drying rack. The dishes themselves belong to the level, which
// moves them between the pile, the turntable and the rack: they go in KITCHEN.dishes.

/** What the dishes level shares with its world. */
export const KITCHEN = {
  /** The dishes while they are off the turntable (in the pile, in the air, in the rack). World space. */
  dishes: new THREE.Group(),
};
KITCHEN.dishes.name = 'kitchen-dishes';

/** The dirty pile: a tea towel on the counter, left of the turntable. */
export const PILE = { at: new THREE.Vector3(-1.0, 0, -1.45), towel: { w: 1.15, d: 0.95, yaw: 0.15 } };

/**
 * The drying rack, right of the turntable, running back from it on a slant: its middle, its turn, its size, the height
 * of its slats' tops, and where along it (its own x) the pegs stand that hold the plates between them.
 */
export const RACK = { at: new THREE.Vector3(1.1, 0, -1.95), yaw: 0.9, w: 1.6, d: 0.62, base: 0.07, pegs: [0.44, 0.56, 0.68, 0.8] };

/** The basin and the tap: in the back left corner, behind the pile. */
export const BASIN = { at: new THREE.Vector3(-1.75, 0, -2.3), r: 0.52, h: 0.27 };

/** The bottle of washing-up liquid and the sponge: at the back, between the turntable and the rack. */
const BOTTLE = new THREE.Vector3(0.3, 0, -2.7);
const SPONGE = new THREE.Vector3(0.55, 0, -2.25);

const TILES = /* glsl */ `
// Square glazed tiles with light grout, each tile a slightly different cream. Far off, the detail fades.
float ts = 0.42;
vec2 g = (lp.xz + vec2(0.21, 0.0)) / ts;
vec2 cell = floor(g);
vec2 f = fract(g);
float e = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)) * ts;
float far = smoothstep(-1.2, -3.0, lp.z);
float soft = lpx * 1.5 + 0.0015 + far * 0.004;
float grout = 1.0 - smoothstep(0.005, 0.005 + soft, e);
float h0 = l_hash31(vec3(cell, 3.0));
float h1 = l_hash31(vec3(cell, 8.0));
vec3 tile = mix(l_srgb(vec3(0.94, 0.91, 0.85)), l_srgb(vec3(0.89, 0.85, 0.77)), h0);
// The glaze pools a touch darker toward each tile's edge, and has a faint mottle.
tile *= 1.0 - 0.06 * (1.0 - smoothstep(0.0, 0.06, e));
tile *= 0.97 + 0.05 * l_noise(vec3(lp.xz * 9.0, h1 * 7.0)) * (1.0 - far);
vec3 groutC = l_srgb(vec3(0.74, 0.7, 0.62));
l_col = mix(tile, groutC, grout);
l_rough = mix(0.2 + 0.08 * h1, 0.85, grout);
l_h = -0.0015 * grout * (1.0 - far);
l_cc = 1.0 - grout;
l_ccr = 0.08;
`;

function counterMaterial(): THREE.MeshPhysicalMaterial {
  return patchProcedural(new THREE.MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 0.55, clearcoatRoughness: 0.08 }), {
    key: 'look-kitchen-tiles-v1',
    surface: TILES,
  });
}

/** A canvas texture of `size` pixels drawn by `draw`. */
function canvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A soft dark blob on the counter under something: it sits there even where the sun's shadow misses. */
function shadowBlob(x: number, z: number, w: number, d: number, opacity: number, yaw = 0): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: contactShadowTexture(), color: '#5a4030', transparent: true, opacity, depthWrite: false }),
  );
  m.position.set(x, 0.0015, z);
  m.rotation.y = yaw;
  m.renderOrder = 1;
  return m;
}

/** The tea towel under the pile: cream linen with two red stripes. */
function teaTowel(): THREE.Mesh {
  const tex = canvasTexture(256, (ctx, s) => {
    ctx.fillStyle = '#f1ebdf';
    ctx.fillRect(0, 0, s, s);
    const rnd = mulberry32(5);
    for (let i = 0; i < 1400; i++) {
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(150,130,100,0.12)';
      ctx.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 3, 1);
    }
    ctx.fillStyle = '#b84a3f';
    for (const y of [0.1, 0.16, 0.84, 0.9]) ctx.fillRect(0, y * s, s, 0.035 * s);
    ctx.fillStyle = '#e9e2d4';
    ctx.fillRect(0, 0.135 * s, s, 0.01 * s);
    ctx.fillRect(0, 0.865 * s, s, 0.01 * s);
  });
  const { w, d, yaw } = PILE.towel;
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.006, d), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
  m.position.set(PILE.at.x, 0.003, PILE.at.z);
  m.rotation.y = yaw;
  m.receiveShadow = true;
  return m;
}

/** The drying rack: a beech tray with a row of pegs either side of the plates and slats under the rest. */
function dryingRack(): THREE.Group {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: '#c79461', roughness: 0.6 });
  const { w, d, base } = RACK;
  const add = (geo: THREE.BufferGeometry, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geo, wood);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  };
  // Two long rails and two end boards; slats across them.
  for (const z of [-d / 2 + 0.03, d / 2 - 0.03]) add(new THREE.BoxGeometry(w, 0.045, 0.05), 0, 0.0225, z);
  for (const x of [-w / 2 + 0.025, w / 2 - 0.025]) add(new THREE.BoxGeometry(0.05, 0.06, d), x, 0.03, 0);
  for (let i = 0; i < 13; i++) add(new THREE.BoxGeometry(0.04, 0.02, d - 0.06), -w / 2 + 0.09 + i * ((w - 0.18) / 12), base - 0.01, 0);
  // Pegs: two rows along the plates' end (the back), a slot between each pair.
  const peg = new THREE.CylinderGeometry(0.013, 0.015, 0.24, 12).translate(0, 0.12, 0);
  for (const x of RACK.pegs) for (const z of [-0.2, 0.2]) add(peg, x, base, z);
  g.position.copy(RACK.at);
  g.rotation.y = RACK.yaw;
  return g;
}

/** The enamel basin of soapy water and its tap. */
function sink(): THREE.Object3D[] {
  const g = new THREE.Group();
  const { r, h } = BASIN;
  // White enamel with a dark blue rolled rim.
  const enamelTex = canvasTexture(64, (ctx, s) => {
    ctx.fillStyle = '#f3f1ec';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#26406e';
    ctx.fillRect(0, 0, s, s * 0.07);
  });
  const profile = [
    [0, 0.0], [r * 0.62, 0.0], [r * 0.66, 0.01], [r * 0.93, h * 0.92], [r, h], [r + 0.012, h - 0.008], [r + 0.006, h - 0.02],
    [r - 0.015, h - 0.012], [r * 0.91, h * 0.85], [r * 0.64, 0.02], [0, 0.02],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const basin = new THREE.Mesh(
    new THREE.LatheGeometry(profile, 64),
    new THREE.MeshPhysicalMaterial({ map: enamelTex, roughness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.1, side: THREE.DoubleSide }),
  );
  basin.castShadow = true;
  basin.receiveShadow = true;
  // The lathe's v runs up its outside and back down inside: the rim band at its middle.
  enamelTex.wrapT = THREE.MirroredRepeatWrapping;
  enamelTex.repeat.set(1, 1);
  const waterY = h * 0.62;
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(r * 0.66 + (r * 0.27 * (waterY - 0.02)) / (h * 0.83), 48).rotateX(-Math.PI / 2),
    new THREE.MeshPhysicalMaterial({ color: '#b9d6e0', roughness: 0.06, clearcoat: 1, transparent: true, opacity: 0.72 }),
  );
  water.position.y = waterY;
  // Soap foam: little bubbles heaped toward the rim.
  const rnd = mulberry32(11);
  const bubbles = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 10, 8),
    new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.25, clearcoat: 1, transparent: true, opacity: 0.9 }),
    90,
  );
  const m = new THREE.Matrix4();
  for (let i = 0; i < 90; i++) {
    const a = rnd() * Math.PI * 2;
    const rr = (0.45 + 0.5 * Math.sqrt(rnd())) * r * 0.62;
    const s = 0.012 + rnd() * 0.03;
    m.compose(new THREE.Vector3(Math.cos(a) * rr, waterY + s * 0.4, Math.sin(a) * rr), new THREE.Quaternion(), new THREE.Vector3(s, s * 0.8, s));
    bubbles.setMatrixAt(i, m);
  }
  const chrome = new THREE.MeshStandardMaterial({ color: '#d9dde2', metalness: 1, roughness: 0.16 });
  // The tap: a pillar behind the basin and a swan neck over it.
  const pillarAt = new THREE.Vector3(0.05, 0, -r - 0.12);
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 0.55, 20).translate(0, 0.275, 0), chrome);
  pillar.position.copy(pillarAt);
  const neck = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.CubicBezierCurve3(
        new THREE.Vector3(pillarAt.x, 0.54, pillarAt.z),
        new THREE.Vector3(pillarAt.x, 0.78, pillarAt.z),
        new THREE.Vector3(pillarAt.x, 0.8, pillarAt.z + 0.36),
        new THREE.Vector3(pillarAt.x, 0.6, pillarAt.z + 0.42),
      ),
      32,
      0.022,
      14,
    ),
    chrome,
  );
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 16), new THREE.MeshStandardMaterial({ color: '#f2efe8', roughness: 0.35 }));
  knob.position.set(pillarAt.x + 0.11, 0.36, pillarAt.z);
  knob.rotation.z = Math.PI / 2;
  // Washing-up liquid: a soft green bottle with a white cap, and a yellow sponge with its green scrub on top.
  const bottle = new THREE.Mesh(
    new THREE.LatheGeometry(
      [[0, 0], [0.075, 0], [0.085, 0.02], [0.085, 0.22], [0.06, 0.29], [0.028, 0.31], [0.028, 0.33], [0, 0.33]].map(([x, y]) => new THREE.Vector2(x, y)),
      32,
    ),
    new THREE.MeshPhysicalMaterial({ color: '#8fd1a8', roughness: 0.2, clearcoat: 0.8 }),
  );
  bottle.position.copy(BOTTLE);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.05, 16), new THREE.MeshStandardMaterial({ color: '#f5f5f2', roughness: 0.4 }));
  cap.position.set(bottle.position.x, 0.355, bottle.position.z);
  const sponge = new THREE.Group();
  const soft = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.07, 0.12), new THREE.MeshStandardMaterial({ color: '#f2c84b', roughness: 0.95 }));
  soft.position.y = 0.035;
  const scrub = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.022, 0.12), new THREE.MeshStandardMaterial({ color: '#4f8a4a', roughness: 1 }));
  scrub.position.y = 0.081;
  sponge.add(soft, scrub);
  sponge.position.copy(SPONGE);
  sponge.rotation.y = 0.5;
  for (const o of [pillar, neck, knob, bottle, cap, soft, scrub]) {
    o.castShadow = true;
    o.receiveShadow = true;
  }
  g.add(basin, water, bubbles, pillar, neck, knob);
  g.position.copy(BASIN.at);
  return [g, bottle, cap, sponge];
}

export function buildKitchenBackdrop(): Backdrop {
  const b = buildWindowBackdrop();
  // The desk becomes the tiled counter: same plane, the kitchen's surface.
  b.group.traverse((o) => {
    const m = o as THREE.Mesh;
    const geo = m.geometry as THREE.PlaneGeometry | undefined;
    if (m.isMesh && geo?.type === 'PlaneGeometry' && geo.parameters.width === 18) m.material = counterMaterial();
  });
  b.group.add(
    teaTowel(),
    dryingRack(),
    ...sink(),
    shadowBlob(PILE.at.x, PILE.at.z, PILE.towel.w * 1.25, PILE.towel.d * 1.25, 0.35, PILE.towel.yaw),
    shadowBlob(RACK.at.x, RACK.at.z, RACK.w * 1.3, RACK.d * 1.6, 0.4, RACK.yaw),
    shadowBlob(BASIN.at.x, BASIN.at.z, BASIN.r * 2.8, BASIN.r * 2.8, 0.5),
    shadowBlob(BOTTLE.x, BOTTLE.z, 0.5, 0.5, 0.45),
    shadowBlob(SPONGE.x, SPONGE.z, 0.5, 0.4, 0.35, 0.5),
    KITCHEN.dishes,
  );
  return b;
}
