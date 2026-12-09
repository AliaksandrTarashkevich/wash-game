import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { AXES, ATLAS, atlasGlsl, atlasUniforms, blockPatches, layoutAtlas, type AtlasUniforms, type Frame, type Patch } from './atlas';
import { LAYER_GLSL, NOISE_GLSL } from './glsl';

/** One washable frame and what carries it into the atlas. */
export interface FrameSource {
  frame: Frame;
  /** The frame's root (wall group, bench, lamp), a child of the turntable: its matrix places the frame on the table. */
  root: THREE.Object3D;
  /** The meshes that carry the frame's surface. Their matrices are identity: object space is the root's space. */
  meshes: THREE.Mesh[];
  /** Other solids, in turntable space: surface points inside them are hidden and don't count. */
  occluders: THREE.Box3[];
  /**
   * For a prop in front of the wall: the wall's face (its z in turntable space) and how close to it a side of the prop
   * that faces it is out of the stream's reach. Such sides don't count (twin: facesWall in level1/frames.ts).
   */
  wallBehind?: { z: number; gap: number };
}

const MAX_OCC = 2;

const SURFACE_VERT = /* glsl */ `
varying vec3 vLocal;
varying vec3 vNormalL;
void main() {
  vec4 p = vec4(position, 1.0);
  vec3 n = normal;
#ifdef USE_INSTANCING
  p = instanceMatrix * p;
  n = mat3(instanceMatrix) * n;
#endif
  vLocal = p.xyz;
  vNormalL = n;
  gl_Position = projectionMatrix * viewMatrix * p;
}
`;

// Writes, for the texel under each fragment: its point and normal on the table, whether it counts (1: the outermost
// surface here belongs to this patch and is not hidden; 0.5: it holds a surface that doesn't count; 0, left by the
// clear: nothing), and the patterns of the three layers at its spot.
const SURFACE_FRAG = (frames: number, patches: number) => /* glsl */ `
layout(location = 0) out highp vec4 oPos;
layout(location = 1) out highp vec4 oNormal;
layout(location = 2) out highp vec4 oPattern;
uniform int uFrame;
uniform int uPatch;
uniform mat4 uRootToTable;
uniform vec3 uOccMin[${MAX_OCC}];
uniform vec3 uOccMax[${MAX_OCC}];
uniform int uOccCount;
uniform vec3 uWallBehind;
varying vec3 vLocal;
varying vec3 vNormalL;
${atlasGlsl(frames, patches)}
${NOISE_GLSL}
${LAYER_GLSL}
void main() {
  vec3 n = normalize(vNormalL);
  int pi = w_patchFor(uFrame, vLocal, n);
  vec3 P = (uRootToTable * vec4(vLocal, 1.0)).xyz;
  vec3 N = normalize(mat3(uRootToTable) * n);
  vec2 c = w_texelCoords(uPatch, floor(gl_FragCoord.xy));
  bool inside = c.x >= 0.0 && c.x <= 1.0 && c.y >= 0.0 && c.y <= 1.0;
  bool hid = false;
  for (int i = 0; i < ${MAX_OCC}; i++) {
    if (i < uOccCount && all(greaterThan(P, uOccMin[i])) && all(lessThan(P, uOccMax[i]))) hid = true;
  }
  // A prop's side that faces the wall from up close: no stream gets in there.
  if (uWallBehind.x > 0.5 && N.z < -0.5 && P.z < uWallBehind.y + uWallBehind.z) hid = true;
  float counts = (pi == uPatch && inside && !hid) ? 1.0 : 0.5;
  oPos = vec4(P, 1.0);
  oNormal = vec4(N, counts);
  oPattern = vec4(layerPatterns(c * uPS[uPatch].xy + w_seed(uPatch)), 0.0);
}
`;

export const QUAD_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Grows each patch's surfaces by a texel into the empty texels around them, within the patch, so the live mask
// can be sampled with filtering right up to a silhouette. Grown texels don't count.
export const DILATE_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oPos;
layout(location = 1) out highp vec4 oNormal;
layout(location = 2) out highp vec4 oPattern;
uniform sampler2D uPos;
uniform sampler2D uNormal;
uniform sampler2D uPattern;
uniform sampler2D uBlocks;
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec4 p = texelFetch(uPos, t, 0);
  vec4 n = texelFetch(uNormal, t, 0);
  vec4 pat = texelFetch(uPattern, t, 0);
  if (n.w == 0.0) {
    float own = texelFetch(uBlocks, t / ${ATLAS.block}, 0).r;
    ivec2 size = textureSize(uPos, 0);
    for (int k = 0; k < 8; k++) {
      ivec2 d = k == 0 ? ivec2(1, 0) : k == 1 ? ivec2(-1, 0) : k == 2 ? ivec2(0, 1) : k == 3 ? ivec2(0, -1)
              : k == 4 ? ivec2(1, 1) : k == 5 ? ivec2(-1, 1) : k == 6 ? ivec2(1, -1) : ivec2(-1, -1);
      ivec2 q = t + d;
      if (q.x < 0 || q.y < 0 || q.x >= size.x || q.y >= size.y) continue;
      if (texelFetch(uBlocks, q / ${ATLAS.block}, 0).r != own) continue;
      vec4 nq = texelFetch(uNormal, q, 0);
      if (nq.w == 0.0) continue;
      p = texelFetch(uPos, q, 0);
      n = vec4(nq.xyz, 0.5);
      pat = texelFetch(uPattern, q, 0);
      break;
    }
  }
  oPos = p;
  oNormal = n;
  oPattern = pat;
}
`;

export const DILATE_PASSES = 3;

// Per 16×16 block: the mean of the points (uWhich 0) or normals (1) of the texels that count, and how many count.
export const BLOCK_MEAN_FRAG = /* glsl */ `
uniform sampler2D uPos;
uniform sampler2D uNormal;
uniform int uWhich;
void main() {
  ivec2 origin = ivec2(gl_FragCoord.xy) * ${ATLAS.block};
  vec3 sum = vec3(0.0);
  float n = 0.0;
  for (int y = 0; y < ${ATLAS.block}; y++) {
    for (int x = 0; x < ${ATLAS.block}; x++) {
      ivec2 tc = origin + ivec2(x, y);
      vec4 nr = texelFetch(uNormal, tc, 0);
      if (nr.w < 0.75) continue;
      sum += uWhich == 0 ? texelFetch(uPos, tc, 0).xyz : nr.xyz;
      n += 1.0;
    }
  }
  gl_FragColor = vec4(n > 0.0 ? sum / n : vec3(0.0), n);
}
`;

function mrtTarget(depth: boolean): THREE.WebGLRenderTarget {
  const t = new THREE.WebGLRenderTarget(ATLAS.W, ATLAS.H, {
    count: 3,
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    depthBuffer: depth,
    stencilBuffer: false,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
  });
  // The surface shader reads the patterns between texels: their thresholded edges stay crisp but follow a smooth line.
  t.textures[2].minFilter = THREE.LinearFilter;
  t.textures[2].magFilter = THREE.LinearFilter;
  return t;
}

/**
 * Where every texel of the dirt atlas sits on the table, rendered once at load: the meshes of each frame are drawn
 * into each of its patches by an orthographic camera looking at that face from outside, so the outermost surface
 * wins. textures[0]: point in turntable space; textures[1]: normal + whether the texel counts; textures[2]: the
 * patterns of mud, grime and moss there (LAYER_GLSL), so the passes that count dirt needn't compute them.
 */
export class SurfaceAtlas {
  readonly frames: Frame[];
  readonly patches: Patch[];
  readonly uniforms: AtlasUniforms;
  /** The atlas's size in texels (DirtSurfaces in mask.ts). */
  readonly width = ATLAS.W;
  readonly height = ATLAS.H;
  /** Water runs down its side patches. */
  readonly drips = true;
  /** Patch index of each 16×16 block of the atlas, −1 where none: R32F, one texel per block. */
  readonly blocks: THREE.DataTexture;
  readonly blockPatch: Int16Array;
  private target: THREE.WebGLRenderTarget | null = null;

  constructor(frames: Frame[]) {
    this.frames = frames;
    this.patches = layoutAtlas(frames);
    this.uniforms = atlasUniforms(frames, this.patches);
    this.blockPatch = blockPatches(this.patches);
    const bw = ATLAS.W / ATLAS.block;
    const bh = ATLAS.H / ATLAS.block;
    this.blocks = new THREE.DataTexture(Float32Array.from(this.blockPatch), bw, bh, THREE.RedFormat, THREE.FloatType);
    this.blocks.minFilter = THREE.NearestFilter;
    this.blocks.magFilter = THREE.NearestFilter;
    this.blocks.needsUpdate = true;
  }

  /** Point, normal + counts, and the layer patterns. Valid after render(). */
  get position(): THREE.Texture {
    return this.target!.textures[0];
  }

  get normal(): THREE.Texture {
    return this.target!.textures[1];
  }

  get pattern(): THREE.Texture {
    return this.target!.textures[2];
  }

  /**
   * Where each 16×16 block of the atlas sits on the table: the mean point (turntable space) and normal of its texels
   * that count, with their number in w. Read back from the GPU; for placing effects on a part. Valid after render().
   */
  async blockMeans(renderer: THREE.WebGLRenderer): Promise<{ points: Float32Array; normals: Float32Array }> {
    const bw = ATLAS.W / ATLAS.block;
    const bh = ATLAS.H / ATLAS.block;
    const t = new THREE.WebGLRenderTarget(bw, bh, {
      type: THREE.FloatType,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
    });
    const mat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: BLOCK_MEAN_FRAG,
      uniforms: { uPos: { value: this.position }, uNormal: { value: this.normal }, uWhich: { value: 0 } },
      depthTest: false,
      depthWrite: false,
    });
    const quad = new FullScreenQuad(mat);
    const read = (which: number) => {
      mat.uniforms.uWhich.value = which;
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(t);
      quad.render(renderer);
      renderer.setRenderTarget(prev);
      return renderer.readRenderTargetPixelsAsync(t, 0, 0, bw, bh, new Float32Array(bw * bh * 4)) as Promise<Float32Array>;
    };
    try {
      const points = await read(0);
      const normals = await read(1);
      return { points, normals };
    } finally {
      quad.dispose();
      mat.dispose();
      t.dispose();
    }
  }

  /** GLSL for the atlas tables, sized for this level. */
  glsl(): string {
    return atlasGlsl(this.frames.length, this.patches.length);
  }

  /** Renders the surfaces of every frame into its patches, then grows them into the empty texels around. */
  render(renderer: THREE.WebGLRenderer, sources: FrameSource[]): void {
    const a = mrtTarget(true);
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: SURFACE_VERT,
      fragmentShader: SURFACE_FRAG(this.frames.length, this.patches.length),
      uniforms: {
        ...this.uniforms,
        uFrame: { value: 0 },
        uPatch: { value: 0 },
        uRootToTable: { value: new THREE.Matrix4() },
        uOccMin: { value: Array.from({ length: MAX_OCC }, () => new THREE.Vector3()) },
        uOccMax: { value: Array.from({ length: MAX_OCC }, () => new THREE.Vector3()) },
        uOccCount: { value: 0 },
        uWallBehind: { value: new THREE.Vector3() },
      },
    });
    const prevTarget = renderer.getRenderTarget();
    const prevColor = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    const prevAutoClear = renderer.autoClear;
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = false;
    renderer.setRenderTarget(a);
    renderer.clear(true, true, false);

    const camera = new THREE.OrthographicCamera();
    for (const src of sources) {
      const f = src.frame;
      if (src.occluders.length > MAX_OCC) throw new Error(`at most ${MAX_OCC} occluders per frame`);
      const scene = new THREE.Scene();
      scene.overrideMaterial = mat;
      for (const m of src.meshes) {
        m.updateMatrix();
        if (!m.matrix.equals(new THREE.Matrix4())) throw new Error(`${f.name}: washable meshes must sit at identity`);
        const c = m.clone();
        c.castShadow = false;
        c.receiveShadow = false;
        scene.add(c);
      }
      src.root.updateMatrix();
      const u = mat.uniforms;
      u.uFrame.value = f.id;
      u.uRootToTable.value.copy(src.root.matrix);
      u.uOccCount.value = src.occluders.length;
      u.uWallBehind.value.set(src.wallBehind ? 1 : 0, src.wallBehind?.z ?? 0, src.wallBehind?.gap ?? 0);
      src.occluders.forEach((b, i) => {
        u.uOccMin.value[i].copy(b.min);
        u.uOccMax.value[i].copy(b.max);
      });
      const center = new THREE.Vector3().addVectors(f.min, f.max).multiplyScalar(0.5);
      const half = new THREE.Vector3().subVectors(f.max, f.min).multiplyScalar(0.5);
      for (const p of this.patches.filter((q) => q.frame === f.id)) {
        const ax = AXES[p.axis];
        const depth = Math.abs(ax.n.dot(half));
        const margin = 0.05;
        camera.position.copy(center).addScaledVector(ax.n, depth + margin);
        camera.up.copy(ax.v);
        camera.lookAt(center);
        // The content fills the patch inside its gutter; the gutter sees a little past the frame's edges.
        const g = ATLAS.gutter;
        const hw = (p.size.x / 2) * (p.rect.w / (p.rect.w - 2 * g));
        const hh = (p.size.y / 2) * (p.rect.h / (p.rect.h - 2 * g));
        camera.left = -hw;
        camera.right = hw;
        camera.top = hh;
        camera.bottom = -hh;
        camera.near = margin - 0.001;
        camera.far = margin + 2 * depth + 0.001;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        u.uPatch.value = p.index;
        mat.uniformsNeedUpdate = true;
        a.viewport.set(p.rect.x, p.rect.y, p.rect.w, p.rect.h);
        a.scissor.set(p.rect.x, p.rect.y, p.rect.w, p.rect.h);
        a.scissorTest = true;
        renderer.setRenderTarget(a);
        renderer.render(scene, camera);
      }
    }
    a.viewport.set(0, 0, ATLAS.W, ATLAS.H);
    a.scissor.set(0, 0, ATLAS.W, ATLAS.H);
    a.scissorTest = false;
    mat.dispose();

    // Grow into the empty texels: ping-pong between two targets.
    const b = mrtTarget(false);
    const dilate = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: QUAD_VERT,
      fragmentShader: DILATE_FRAG,
      uniforms: { uPos: { value: null }, uNormal: { value: null }, uPattern: { value: null }, uBlocks: { value: this.blocks } },
      depthTest: false,
      depthWrite: false,
    });
    const quad = new FullScreenQuad(dilate);
    let src = a;
    let dst = b;
    for (let i = 0; i < DILATE_PASSES; i++) {
      dilate.uniforms.uPos.value = src.textures[0];
      dilate.uniforms.uNormal.value = src.textures[1];
      dilate.uniforms.uPattern.value = src.textures[2];
      renderer.setRenderTarget(dst);
      quad.render(renderer);
      [src, dst] = [dst, src];
    }
    quad.dispose();
    dilate.dispose();
    dst.dispose();
    this.target?.dispose();
    this.target = src;

    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevColor, prevAlpha);
    renderer.autoClear = prevAutoClear;
  }
}
