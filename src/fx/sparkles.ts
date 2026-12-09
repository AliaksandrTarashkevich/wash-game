import * as THREE from 'three';
import { mulberry32 } from '../rand';

/** A spot on a part's surface, in the space the sparkles live in (the turntable's). */
export interface SparkleSpot {
  point: THREE.Vector3;
  normal: THREE.Vector3;
}

/**
 * How a burst looks: seconds each sparkle lives and how long a burst keeps starting new ones; sizes in meters; how far
 * in front of the surface they float and how fast they drift up.
 */
export const SPARKLE = { life: 0.8, spread: 0.5, size: [0.018, 0.036], lift: 0.02, rise: [0.03, 0.07], max: 512 };

/** How many sparkles a part gets: a few for a small part, more for a big one, never a crowd. */
export const sparkleCount = (spots: number) => Math.min(36, 6 + Math.round(spots / 10));

const VERT = /* glsl */ `
attribute vec4 aStart; // where it starts, and when it is born (seconds)
attribute vec4 aMotion; // drift in m/s, and its size in meters
uniform float uTime;
uniform float uScale;
uniform float uLife;
varying float vAlpha;
varying float vSpin;
void main() {
  float age = uTime - aStart.w;
  float life = clamp(age / uLife, 0.0, 1.0);
  vec4 mv = modelViewMatrix * vec4(aStart.xyz + aMotion.xyz * max(age, 0.0), 1.0);
  gl_Position = projectionMatrix * mv;
  // Pops up quickly, shrinks away slowly.
  float grow = smoothstep(0.0, 0.18, life) * (1.0 - smoothstep(0.55, 1.0, life));
  gl_PointSize = (age >= 0.0 && age < uLife) ? aMotion.w * grow * uScale / -mv.z : 0.0;
  vAlpha = 1.0 - smoothstep(0.65, 1.0, life);
  // A slow twirl, each sparkle from its own angle.
  vSpin = age * 1.6 + aStart.w * 37.0;
}
`;

const FRAG = /* glsl */ `
uniform sampler2D uSheet;
uniform vec4 uCell; // the sparkle's cell of the sheet in uv: left, bottom, width, height
varying float vAlpha;
varying float vSpin;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float s = sin(vSpin);
  float k = cos(vSpin);
  c = mat2(k, -s, s, k) * c;
  if (abs(c.x) > 0.5 || abs(c.y) > 0.5) discard;
  vec4 t = texture2D(uSheet, uCell.xy + (vec2(c.x, -c.y) + 0.5) * uCell.zw);
  // Warmed toward white, a touch over 1 so the bloom gives the centre a soft glow.
  gl_FragColor = vec4(mix(t.rgb, vec3(1.0, 0.95, 0.85), 0.45) * 1.3, t.a * vAlpha * 0.9);
}
`;

/**
 * Bursts of the sparkle icon over a part that just came clean: soft and short, drifting up off the surface. The
 * points live in the turntable's space, so add `points` to the turntable.
 */
export class Sparkles {
  readonly points: THREE.Points;
  private readonly start: THREE.BufferAttribute;
  private readonly motion: THREE.BufferAttribute;
  private readonly mat: THREE.ShaderMaterial;
  private next = 0;
  private time = 0;
  private lastBirth = -Infinity;
  private readonly rand = mulberry32(7);

  /** `cell`: the sparkle's cell of the icon sheet in uv (left, bottom, width, height). */
  constructor(sheet: THREE.Texture, cell: THREE.Vector4) {
    const geo = new THREE.BufferGeometry();
    this.start = new THREE.BufferAttribute(new Float32Array(SPARKLE.max * 4).fill(-1e3), 4);
    this.motion = new THREE.BufferAttribute(new Float32Array(SPARKLE.max * 4), 4);
    this.start.setUsage(THREE.DynamicDrawUsage);
    this.motion.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKLE.max * 3), 3));
    geo.setAttribute('aStart', this.start);
    geo.setAttribute('aMotion', this.motion);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTime: { value: 0 },
        uScale: { value: 512 },
        uLife: { value: SPARKLE.life },
        uSheet: { value: sheet },
        uCell: { value: cell },
      },
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    this.points.visible = false;
  }

  /** Pixels per meter at one meter from the camera. */
  setScale(scale: number): void {
    this.mat.uniforms.uScale.value = scale;
  }

  /** Scatters `count` sparkles over the spots of a part, starting `delay` seconds from now and over a fraction after. */
  burst(spots: SparkleSpot[], count: number, delay = 0): void {
    if (spots.length === 0) return;
    const r = this.rand;
    const p = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const spot = spots[Math.floor(r() * spots.length)];
      const born = this.time + delay + r() * SPARKLE.spread;
      p.copy(spot.point).addScaledVector(spot.normal, SPARKLE.lift * (0.6 + 0.8 * r()));
      // A little sideways jitter, so neighbours from one spot don't stack.
      p.x += (r() - 0.5) * 0.03;
      p.y += (r() - 0.5) * 0.03;
      p.z += (r() - 0.5) * 0.03;
      const rise = SPARKLE.rise[0] + r() * (SPARKLE.rise[1] - SPARKLE.rise[0]);
      const size = SPARKLE.size[0] + r() * (SPARKLE.size[1] - SPARKLE.size[0]);
      const k = this.next;
      this.next = (this.next + 1) % SPARKLE.max;
      this.start.setXYZW(k, p.x, p.y, p.z, born);
      this.motion.setXYZW(k, spot.normal.x * 0.02 + (r() - 0.5) * 0.02, rise, spot.normal.z * 0.02 + (r() - 0.5) * 0.02, size);
      this.lastBirth = Math.max(this.lastBirth, born);
    }
    this.start.needsUpdate = true;
    this.motion.needsUpdate = true;
    this.points.visible = true;
  }

  update(dt: number): void {
    this.time += dt;
    this.mat.uniforms.uTime.value = this.time;
    this.points.visible = this.time < this.lastBirth + SPARKLE.life;
  }

  /** Whether a burst still twinkles, or is yet to start. */
  get busy(): boolean {
    return this.points.visible;
  }
}
