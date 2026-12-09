import * as THREE from 'three';
import { mulberry32 } from '../rand';
import { LOOK_NOISE } from './glsl';
import { blob, blur, canvas2d, toTexture } from './paint';
import type { Backdrop } from './types';

// Background "sky": the diorama floats like a little island over a sea of clouds in the late afternoon.
// The sea is a shader that drifts slowly and runs out to the horizon; the puffs rising out of it are
// painted cards; the sky is a dome drawn behind everything. Sea and dome share one sky colour, so the
// far haze meets the horizon without a seam.

const SEA_Y = -1.45;

const SKY_GLSL = /* glsl */ `
vec3 skyColor(vec3 dir) {
  vec3 zenith = vec3(0.39, 0.56, 0.82);
  vec3 horizon = vec3(1.0, 0.78, 0.58);
  vec3 below = vec3(0.98, 0.78, 0.66);
  float e = dir.y;
  vec3 col = mix(horizon, zenith, smoothstep(0.0, 0.42, e));
  col = mix(col, below, smoothstep(0.0, -0.12, e));
  // The low sun is off to the left: a warm glow on that side of the horizon.
  vec3 sunDir = normalize(vec3(-0.5, 0.04, -1.0));
  float g = max(dot(dir, sunDir), 0.0);
  col += vec3(1.0, 0.62, 0.3) * (0.35 * pow(g, 6.0) + 0.6 * pow(g, 40.0));
  return col;
}
`;

const DOME_VERT = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const DOME_FRAG = /* glsl */ `
varying vec3 vW;
${SKY_GLSL}
void main() {
  gl_FragColor = vec4(skyColor(normalize(vW - cameraPosition)), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const SEA_VERT = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  // The sea runs far past the camera's far plane: keep it just inside instead of cutting it off.
  gl_Position.z = min(gl_Position.z, gl_Position.w * 0.99999);
}
`;

const SEA_FRAG = /* glsl */ `
uniform float uTime;
varying vec3 vW;
${LOOK_NOISE}
${SKY_GLSL}
// Billowy height, like the tops of cumulus: sums of folded noise. Octaves too fine for the pixel fade out.
float billows(vec2 p, float px) {
  float h = 0.0;
  float a = 0.55;
  float f = 1.0;
  for (int i = 0; i < 5; i++) {
    h += a * abs(l_noise(vec3(p * f, float(i) * 3.7 + uTime * 0.008))) * l_aa(f, px);
    f *= 2.07;
    a *= 0.5;
  }
  return h;
}
void main() {
  vec2 p = vW.xz * vec2(0.26, 0.4) + vec2(uTime * 0.014, 0.0);
  float px = length(fwidth(p));
  // Big clumps with deep gaps between them, billows on top.
  float clump = smoothstep(-0.25, 0.35, l_noise(vec3(p * 0.33, 5.0 + uTime * 0.004)));
  float h = billows(p, px) * (0.35 + 0.65 * clump) + 0.25 * clump;
  // Light from the left: compare with the height a step towards the light.
  vec2 o = vec2(-0.08, 0.025);
  float hl = billows(p + o, px) * (0.35 + 0.65 * smoothstep(-0.25, 0.35, l_noise(vec3((p + o) * 0.33, 5.0 + uTime * 0.004)))) + 0.25 * smoothstep(-0.25, 0.35, l_noise(vec3((p + o) * 0.33, 5.0 + uTime * 0.004)));
  float lit = clamp(0.5 + (h - hl) * 9.0, 0.0, 1.0);
  float t = smoothstep(0.1, 0.55, h);
  vec3 deep = vec3(0.45, 0.42, 0.62);
  vec3 shade = vec3(0.76, 0.66, 0.76);
  vec3 mid = vec3(1.02, 0.82, 0.74);
  vec3 top = vec3(1.1, 0.96, 0.82);
  vec3 col = mix(deep, shade, smoothstep(0.0, 0.3, h));
  col = mix(col, mid, t);
  col = mix(col, top, smoothstep(0.4, 0.85, lit) * smoothstep(0.15, 0.6, t));
  col += vec3(1.0, 0.66, 0.35) * 0.3 * smoothstep(0.7, 1.0, lit) * t;
  // Far away the sea melts into the sky.
  vec3 dir = normalize(vW - cameraPosition);
  float d = length(vW.xz - cameraPosition.xz);
  col = mix(col, skyColor(dir), smoothstep(18.0, 160.0, d));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** A cumulus puff: round billows on a flat base, lit from the upper left, lavender in the shade. */
function paintPuff(seed: number): HTMLCanvasElement {
  const W = 512;
  const H = 256;
  const { c, ctx } = canvas2d(W, H);
  const rnd = mulberry32(seed);
  const base = H * 0.8;
  const billows: Array<[number, number, number]> = [];
  for (let i = 0; i < 30; i++) {
    const t = rnd();
    const hump = Math.sin(Math.PI * t);
    const r = H * (0.08 + 0.15 * hump * (0.55 + 0.45 * rnd()));
    billows.push([W * (0.12 + 0.76 * t), base - r * 0.55 - hump * H * 0.3 * rnd(), r]);
  }
  billows.sort((a, b) => b[1] - a[1]);
  for (const [x, y, r] of billows) blob(ctx, x, y, r, '#ad9fc4', 1, 0.8);
  for (const [x, y, r] of billows) blob(ctx, x - r * 0.25, y - r * 0.3, r * 0.78, '#fff0dc', 0.95, 0.5);
  for (const [x, y, r] of billows) blob(ctx, x - r * 0.4, y - r * 0.45, r * 0.42, '#ffcf96', 0.5, 0.3);
  // The base sinks into the sea: fade it out.
  ctx.globalCompositeOperation = 'destination-out';
  const g = ctx.createLinearGradient(0, base - H * 0.08, 0, base + H * 0.06);
  g.addColorStop(0, 'rgba(0, 0, 0, 0)');
  g.addColorStop(1, 'rgba(0, 0, 0, 1)');
  ctx.fillStyle = g;
  ctx.fillRect(0, base - H * 0.08, W, H);
  ctx.globalCompositeOperation = 'source-over';
  blur(c, 3);
  return c;
}

export function buildSkyBackdrop(): Backdrop {
  const g = new THREE.Group();
  const time = { value: 0 };

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(40, 32, 16),
    new THREE.ShaderMaterial({ vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: false }),
  );
  dome.renderOrder = -10;
  dome.frustumCulled = false;

  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(1600, 808, 80, 40).rotateX(-Math.PI / 2).translate(0, SEA_Y, -396),
    new THREE.ShaderMaterial({ vertexShader: SEA_VERT, fragmentShader: SEA_FRAG, uniforms: { uTime: time } }),
  );
  sea.frustumCulled = false;
  g.add(dome, sea);

  // Puffs rising out of the sea, drifting slowly to the right and wrapping around.
  const rnd = mulberry32(77);
  const textures = [11, 23, 37, 41].map((s) => toTexture(paintPuff(s)));
  const haze = new THREE.Color(1.0, 0.8, 0.66);
  const puffs: Array<{ s: THREE.Sprite; range: number; speed: number }> = [];
  for (let i = 0; i < 24; i++) {
    const z = -5 - Math.pow(rnd(), 0.8) * 38;
    const range = (4 - z) * 0.5 + 2.5;
    const w = 2.4 + rnd() * 3.6;
    const far = THREE.MathUtils.smoothstep(4 - z, 10, 46);
    const mat = new THREE.SpriteMaterial({
      map: textures[i % textures.length],
      color: new THREE.Color(1.15, 1.1, 1.06).lerp(haze, far * 0.45),
      opacity: 1 - far * 0.35,
      depthWrite: false,
      fog: false,
    });
    const s = new THREE.Sprite(mat);
    s.scale.set(w, w * 0.5, 1);
    s.position.set((rnd() * 2 - 1) * range, SEA_Y - 0.02 + w * 0.5 * 0.3, z);
    puffs.push({ s, range, speed: 0.03 + rnd() * 0.03 });
    g.add(s);
  }

  return {
    group: g,
    background: null,
    hemi: { sky: '#e6ecff', ground: '#f4d8c4', intensity: 0.72 },
    env: 0.36,
    update(dt) {
      time.value += dt;
      for (const p of puffs) {
        p.s.position.x += p.speed * dt;
        if (p.s.position.x > p.range) p.s.position.x -= 2 * p.range;
      }
    },
  };
}
