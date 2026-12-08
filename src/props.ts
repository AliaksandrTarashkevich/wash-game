import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mulberry32, wave1 } from './rand';
import { CAP, HEADER, WALL, wallHeight, pillarHeight } from './wall';
import { woodTexture, wetMaskTexture } from './textures';

export const TABLE = { R: 1.0, H: 0.12, topR: 0.945 };

/** Round display turntable: light maple body, dark polished top with a wet patch. */
export function buildTurntable(wetSpots: Array<{ x: number; z: number; r: number }>): THREE.Group {
  const g = new THREE.Group();
  const profile: Array<[number, number]> = [
    [0, 0], [0.975, 0], [0.994, 0.006], [1.0, 0.022], [1.0, 0.098], [0.996, 0.112], [0.986, 0.119], [0.962, 0.1205], [0, 0.1205],
  ];
  const lathe = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 180);
  const maple = woodTexture('#e2b37b', '#c58b50', '#f3d2a0', 3, 260);
  maple.repeat.set(5, 1);
  const body = new THREE.Mesh(lathe, new THREE.MeshStandardMaterial({ map: maple, roughness: 0.46 }));
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  const topGeo = new THREE.CircleGeometry(TABLE.topR, 180).rotateX(-Math.PI / 2);
  const walnut = woodTexture('#5a2914', '#3a170a', '#7e4220', 9, 320);
  const wet = wetMaskTexture(TABLE.topR, wetSpots);
  const topMat = new THREE.MeshStandardMaterial({ map: walnut, roughness: 0.32 });
  topMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWet = { value: wet };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uWet;\nfloat t_wet = 0.0;')
      .replace('#include <map_fragment>', '#include <map_fragment>\nt_wet = texture2D(uWet, vMapUv).r;\ndiffuseColor.rgb *= mix(1.0, 0.7, t_wet);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.04, t_wet);');
  };
  topMat.customProgramCacheKey = () => 'table-top-wet';
  const top = new THREE.Mesh(topGeo, topMat);
  top.position.y = 0.1209;
  top.receiveShadow = true;
  g.add(top);
  return g;
}

/**
 * Moves every child mesh's own transform into its geometry, so each mesh sits at identity and its object space is
 * the group's space: what the dirt atlas needs to find a surface's place from its vertices.
 */
export function bakeTransforms(group: THREE.Group): void {
  for (const child of group.children) {
    const m = child as THREE.Mesh;
    if (!m.isMesh) continue;
    m.updateMatrix();
    m.geometry = m.geometry.clone().applyMatrix4(m.matrix);
    m.position.set(0, 0, 0);
    m.rotation.set(0, 0, 0);
    m.scale.set(1, 1, 1);
    m.updateMatrix();
    m.userData.washable = true;
  }
}

/** A small slatted garden bench. */
export function buildBench(): THREE.Group {
  const g = new THREE.Group();
  const wood = woodTexture('#9a7350', '#6b4c31', '#b8916a', 17, 140);
  const mat = (k: number) => new THREE.MeshStandardMaterial({ map: wood, color: new THREE.Color(0.62 * k, 0.6 * k, 0.56 * k), roughness: 0.78 });
  const L = 0.3;
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.rotation.x = rx;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
  };
  for (let i = 0; i < 3; i++) add(new RoundedBoxGeometry(L, 0.012, 0.03, 2, 0.004), mat(0.94 + i * 0.03), 0, 0.106, -0.034 + i * 0.035);
  for (let i = 0; i < 2; i++) add(new RoundedBoxGeometry(L, 0.028, 0.011, 2, 0.004), mat(0.97), 0, 0.152 + i * 0.04, -0.064 - i * 0.005, -0.12);
  const leg = new RoundedBoxGeometry(0.016, 0.104, 0.016, 2, 0.003);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) add(leg, mat(0.84), sx * (L / 2 - 0.022), 0.052, sz * 0.038);
    add(new RoundedBoxGeometry(0.016, 0.13, 0.014, 2, 0.003), mat(0.84), sx * (L / 2 - 0.022), 0.168, -0.062, -0.12);
    add(new RoundedBoxGeometry(0.014, 0.014, 0.1, 2, 0.003), mat(0.84), sx * (L / 2 - 0.022), 0.058, 0);
  }
  bakeTransforms(g);
  return g;
}

/** An old cast-iron street lamp. */
/** The lamp's glow when it is off and when it comes on at the end of the level, and its light's intensity then. */
export const LAMP = { off: 0.08, on: 2.4, light: 0.08 };

/** Lights the lamp: k from 0 (off) to 1 (fully on). */
export function lightLamp(lamp: THREE.Group, k: number): void {
  const { glass, light } = lamp.userData as { glass: THREE.MeshStandardMaterial; light: THREE.PointLight };
  glass.emissiveIntensity = LAMP.off + (LAMP.on - LAMP.off) * k;
  light.intensity = LAMP.light * k;
}

/** A street lamp; it lights up at the end of the level (lightLamp). Its light is there from the start, at zero. */
export function buildLamp(): THREE.Group {
  const g = new THREE.Group();
  const iron = new THREE.MeshStandardMaterial({ color: '#3b3229', metalness: 0.55, roughness: 0.42 });
  const add = (geo: THREE.BufferGeometry, y: number, m: THREE.Material = iron) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.y = y;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };
  add(new THREE.CylinderGeometry(0.03, 0.04, 0.03, 24), 0.015);
  add(new THREE.CylinderGeometry(0.021, 0.03, 0.026, 24), 0.043);
  add(new THREE.CylinderGeometry(0.0095, 0.0125, 0.4, 16), 0.255);
  add(new THREE.TorusGeometry(0.0135, 0.0042, 8, 24).rotateX(Math.PI / 2), 0.12);
  add(new THREE.TorusGeometry(0.0115, 0.0036, 8, 24).rotateX(Math.PI / 2), 0.41);
  add(new THREE.CylinderGeometry(0.021, 0.012, 0.022, 16), 0.462);
  const glass = new THREE.MeshStandardMaterial({
    color: '#f2dcb4', emissive: '#ffb860', emissiveIntensity: LAMP.off, roughness: 0.06, transparent: true, opacity: 0.45,
  });
  add(new THREE.BoxGeometry(0.05, 0.07, 0.05), 0.508, glass);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = add(new THREE.BoxGeometry(0.006, 0.076, 0.006), 0.508);
      post.position.x = sx * 0.026;
      post.position.z = sz * 0.026;
    }
  }
  add(new THREE.BoxGeometry(0.064, 0.006, 0.064), 0.545);
  const roof = add(new THREE.ConeGeometry(0.05, 0.042, 4, 1), 0.568);
  roof.rotation.y = Math.PI / 4;
  add(new THREE.SphereGeometry(0.009, 12, 8), 0.594);
  bakeTransforms(g);
  // Added from the start so no material recompiles when it comes on.
  const light = new THREE.PointLight('#ffb35c', 0, 0.9, 2);
  light.position.y = 0.508;
  g.add(light);
  g.userData.glass = glass;
  g.userData.light = light;
  return g;
}

const MOSS = ['#334312', '#3d5016', '#495e1b', '#2b3a0d', '#56691f', '#5c6a24'].map((c) => new THREE.Color(c));
const LEAF = ['#2f5a1c', '#3e6b22', '#4c7a29', '#5a8a2e', '#365f1f', '#6a9634'].map((c) => new THREE.Color(c));

/** Where a moss tuft grows on the wall group: a point on the surface and its outward normal, wall space. */
export interface MossAnchor {
  point: THREE.Vector3;
  normal: THREE.Vector3;
}

/**
 * Moss clumps on the wall: along the top, hanging over the front edge, on the caps and at the base. Wall space.
 * Each tuft remembers where it grows, so it can shrink away when the spray takes the moss there.
 */
export function buildMoss(): { mesh: THREE.InstancedMesh; anchors: MossAnchor[] } {
  const rnd = mulberry32(77);
  const { W, T, pillar } = WALL;
  const H = wallHeight();
  const PH = pillarHeight();
  const UP = new THREE.Vector3(0, 1, 0);
  const FRONT = new THREE.Vector3(0, 0, 1);
  const items: Array<{ p: THREE.Vector3; s: number; a: MossAnchor }> = [];
  const tryAdd = (p: THREE.Vector3, s: number, keep: number, point: THREE.Vector3, normal: THREE.Vector3) => {
    if (rnd() < keep) items.push({ p, s, a: { point, normal } });
  };
  const headerTop = H + HEADER.y + HEADER.h / 2;

  for (let i = 0; i < 2600; i++) {
    const x = (rnd() - 0.5) * W;
    const z = (rnd() - 0.5) * (T + 0.01);
    tryAdd(new THREE.Vector3(x, H + 0.05 + rnd() * 0.006, z), 0.0045 + rnd() * 0.009, 0.3 + wave1(x * 7 + 1.3) * 0.7, new THREE.Vector3(x, headerTop, z), UP);
  }
  for (let i = 0; i < 900; i++) {
    const x = (rnd() - 0.5) * W;
    const hang = rnd() * rnd();
    const y = H + 0.045 - hang * 0.12;
    const face = T / 2 + (y > H ? HEADER.overhang : 0);
    tryAdd(new THREE.Vector3(x, y, T / 2 + 0.006 + rnd() * 0.008), 0.003 + rnd() * 0.007 * (1 - hang), 0.15 + wave1(x * 5 + 4.1) * 0.85, new THREE.Vector3(x, y, face), FRONT);
  }
  for (const side of [-1, 1]) {
    const cx = side * (W / 2 + pillar / 2);
    for (let i = 0; i < 420; i++) {
      const x = cx + (rnd() - 0.5) * (pillar + 0.03);
      const z = (rnd() - 0.5) * (pillar + 0.03);
      tryAdd(new THREE.Vector3(x, PH + 0.046 + rnd() * 0.005, z), 0.0045 + rnd() * 0.009, 0.75, new THREE.Vector3(x, PH + CAP.h, z), UP);
    }
    for (let i = 0; i < 80; i++) {
      const hang = rnd() * rnd();
      const x = cx + (rnd() - 0.5) * (pillar + 0.03);
      const y = PH + 0.04 - hang * 0.14;
      const face = pillar / 2 + (y > PH ? CAP.overhang : 0);
      tryAdd(new THREE.Vector3(x, y, pillar / 2 + 0.02 + rnd() * 0.006), 0.003 + rnd() * 0.007, 0.6, new THREE.Vector3(x, y, face), FRONT);
    }
  }
  for (let i = 0; i < 900; i++) {
    const x = (rnd() - 0.5) * (W + pillar * 2);
    const y = rnd() * 0.035;
    const inPillar = Math.abs(x) > W / 2;
    tryAdd(new THREE.Vector3(x, y, T / 2 + 0.008 + rnd() * 0.03 + (inPillar ? 0.02 : 0)), 0.004 + rnd() * 0.01, 0.2 + wave1(x * 6 + 2.2) * 0.8, new THREE.Vector3(x, y, inPillar ? pillar / 2 : T / 2), FRONT);
  }

  const geo = new THREE.IcosahedronGeometry(1, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.98, flatShading: false });
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  items.forEach((it, i) => {
    e.set(rnd() * Math.PI, rnd() * Math.PI, rnd() * Math.PI);
    q.setFromEuler(e);
    m.compose(it.p, q, new THREE.Vector3(it.s, it.s * 0.5, it.s));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, MOSS[Math.floor(rnd() * MOSS.length)].clone().multiplyScalar(0.85 + rnd() * 0.3));
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { mesh, anchors: items.map((it) => it.a) };
}

function leafGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(-0.35, 0.05, -0.6, 0.32, -0.45, 0.55);
  s.bezierCurveTo(-0.32, 0.64, -0.2, 0.56, -0.13, 0.63);
  s.bezierCurveTo(-0.11, 0.86, -0.03, 1.0, 0, 1.06);
  s.bezierCurveTo(0.03, 1.0, 0.11, 0.86, 0.13, 0.63);
  s.bezierCurveTo(0.2, 0.56, 0.32, 0.64, 0.45, 0.55);
  s.bezierCurveTo(0.6, 0.32, 0.35, 0.05, 0, 0);
  const g = new THREE.ShapeGeometry(s, 8);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    p.setZ(i, -0.2 * x * x + 0.1 * y - 0.06 * y * y);
  }
  g.computeVertexNormals();
  return g;
}

function leafMatrix(pos: THREE.Vector3, normal: THREE.Vector3, tip: THREE.Vector3, scale: number, roll: number): THREE.Matrix4 {
  const z = normal.clone().normalize();
  const y = tip.clone().sub(z.clone().multiplyScalar(tip.dot(z))).normalize();
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  const m = new THREE.Matrix4().makeBasis(x, y, z).multiply(new THREE.Matrix4().makeRotationZ(roll));
  m.scale(new THREE.Vector3(scale, scale, scale));
  m.setPosition(pos);
  return m;
}

/** Ivy climbing the left pillar, trailing over the top-left of the wall, a little on the right pillar. Wall space. */
export function buildIvy(): THREE.Group {
  const rnd = mulberry32(91);
  const { W, T, pillar } = WALL;
  const H = wallHeight();
  const PH = pillarHeight();
  const g = new THREE.Group();
  const leafMats: THREE.Matrix4[] = [];
  const leafCols: THREE.Color[] = [];
  const stems: THREE.CatmullRomCurve3[] = [];
  const pz = pillar / 2 + 0.004;
  const lx = -W / 2 - pillar / 2;
  const rx = W / 2 + pillar / 2;
  const jitter = (v: THREE.Vector3, a: number) => v.clone().add(new THREE.Vector3((rnd() - 0.5) * a, (rnd() - 0.5) * a, (rnd() - 0.5) * a)).normalize();

  const addVine = (pts: THREE.Vector3[], normal: THREE.Vector3, tipDir: THREE.Vector3, count: number, size: [number, number]) => {
    const curve = new THREE.CatmullRomCurve3(pts);
    stems.push(curve);
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const p = curve.getPointAt(t);
      const tangent = curve.getTangentAt(t);
      const side = new THREE.Vector3().crossVectors(normal, tangent).normalize();
      for (let k = 0; k < 2; k++) {
        const off = side.clone().multiplyScalar((k === 0 ? 1 : -1) * (0.008 + rnd() * 0.014));
        const pos = p.clone().add(off).add(normal.clone().multiplyScalar(0.002 + rnd() * 0.01));
        const tip = jitter(tipDir.clone().add(side.clone().multiplyScalar(k === 0 ? 0.6 : -0.6)), 0.8);
        leafMats.push(leafMatrix(pos, jitter(normal, 0.7), tip, size[0] + rnd() * (size[1] - size[0]), (rnd() - 0.5) * 0.6));
        leafCols.push(LEAF[Math.floor(rnd() * LEAF.length)].clone().multiplyScalar(0.82 + rnd() * 0.36));
      }
    }
  };
  const front = new THREE.Vector3(0, 0, 1);
  const up = new THREE.Vector3(0, 1, 0);
  const down = new THREE.Vector3(0, -1, 0);
  addVine([new THREE.Vector3(lx + 0.01, 0.0, pz), new THREE.Vector3(lx - 0.03, 0.16, pz), new THREE.Vector3(lx + 0.03, 0.32, pz), new THREE.Vector3(lx - 0.02, 0.48, pz), new THREE.Vector3(lx + 0.03, 0.62, pz), new THREE.Vector3(lx + 0.05, PH, pz)], front, up, 26, [0.024, 0.04]);
  addVine([new THREE.Vector3(lx + 0.06, PH + 0.05, 0.0), new THREE.Vector3(-W / 2 + 0.05, H + 0.06, 0.01), new THREE.Vector3(-W / 2 + 0.22, H + 0.06, -0.01), new THREE.Vector3(-W / 2 + 0.36, H + 0.058, 0.0)], up, new THREE.Vector3(1, 0, 0.2), 12, [0.022, 0.034]);
  // A few short strands hang over the front by the left pillar; none over the balloon in the mural.
  for (const hx of [0.04, 0.09]) {
    const x = -W / 2 + hx;
    const len = 0.06 + rnd() * 0.08;
    addVine([new THREE.Vector3(x, H + 0.05, T / 2 + 0.01), new THREE.Vector3(x + 0.01, H - len * 0.5, T / 2 + 0.012), new THREE.Vector3(x - 0.005, H - len, T / 2 + 0.01)], front, down, 5 + Math.floor(len * 30), [0.02, 0.032]);
  }
  addVine([new THREE.Vector3(rx - 0.02, 0.0, pz), new THREE.Vector3(rx + 0.03, 0.14, pz), new THREE.Vector3(rx - 0.01, 0.28, pz)], front, up, 9, [0.022, 0.034]);
  addVine([new THREE.Vector3(-W / 2 + 0.02, 0.0, T / 2 + 0.01), new THREE.Vector3(-W / 2 + 0.12, 0.05, T / 2 + 0.01), new THREE.Vector3(-W / 2 + 0.22, 0.02, T / 2 + 0.01)], front, up, 7, [0.02, 0.03]);

  const leaves = new THREE.InstancedMesh(leafGeometry(), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, side: THREE.DoubleSide }), leafMats.length);
  leafMats.forEach((m, i) => {
    leaves.setMatrixAt(i, m);
    leaves.setColorAt(i, leafCols[i]);
  });
  leaves.castShadow = true;
  leaves.receiveShadow = true;
  g.add(leaves);

  const stemMat = new THREE.MeshStandardMaterial({ color: '#3d3220', roughness: 0.85 });
  for (const c of stems) {
    const m = new THREE.Mesh(new THREE.TubeGeometry(c, 48, 0.0014, 5), stemMat);
    m.castShadow = true;
    g.add(m);
  }
  return g;
}

function bladeGeometry(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1, 1, 4).translate(0, 0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) * (1 - y * 0.92));
    p.setZ(i, y * y * 0.35);
  }
  g.computeVertexNormals();
  return g;
}

/** Grass tufts and small leafy plants on the turntable top. Turntable space. */
export function buildGrass(tufts: Array<[number, number]>): THREE.Group {
  const rnd = mulberry32(31);
  const g = new THREE.Group();
  const blades: THREE.Matrix4[] = [];
  const cols: THREE.Color[] = [];
  const grassCols = ['#6f9a2e', '#87ac3a', '#5d8526', '#a2b84a', '#7aa034'].map((c) => new THREE.Color(c));
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (const [tx, tz] of tufts) {
    const n = 16 + Math.floor(rnd() * 10);
    for (let i = 0; i < n; i++) {
      const r = rnd() * 0.016;
      const a = rnd() * Math.PI * 2;
      e.set((rnd() - 0.5) * 0.45, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.45);
      q.setFromEuler(e);
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(tx + Math.cos(a) * r, TABLE.H, tz + Math.sin(a) * r),
        q,
        new THREE.Vector3(0.006 + rnd() * 0.005, 0.016 + rnd() * 0.026, 0.03),
      );
      blades.push(m);
      cols.push(grassCols[Math.floor(rnd() * grassCols.length)].clone().multiplyScalar(0.85 + rnd() * 0.3));
    }
  }
  const mesh = new THREE.InstancedMesh(bladeGeometry(), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, side: THREE.DoubleSide }), blades.length);
  blades.forEach((m, i) => {
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, cols[i]);
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  g.add(mesh);
  return g;
}

/** Small leafy plants at given spots on the turntable. Turntable space. */
export function buildPlants(spots: Array<[number, number, number]>): THREE.InstancedMesh {
  const rnd = mulberry32(57);
  const mats: THREE.Matrix4[] = [];
  const cols: THREE.Color[] = [];
  for (const [x, z, n] of spots) {
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const r = rnd() * 0.025;
      const pos = new THREE.Vector3(x + Math.cos(a) * r, TABLE.H + 0.004 + rnd() * 0.03, z + Math.sin(a) * r);
      const outward = new THREE.Vector3(Math.cos(a), 0.9 + rnd(), Math.sin(a)).normalize();
      const normal = new THREE.Vector3(Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5).normalize();
      mats.push(leafMatrix(pos, normal, outward, 0.022 + rnd() * 0.02, (rnd() - 0.5) * 0.5));
      cols.push(LEAF[Math.floor(rnd() * LEAF.length)].clone().multiplyScalar(0.85 + rnd() * 0.35));
    }
  }
  const mesh = new THREE.InstancedMesh(leafGeometry(), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, side: THREE.DoubleSide }), mats.length);
  mats.forEach((m, i) => {
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, cols[i]);
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
