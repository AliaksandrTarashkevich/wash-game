import * as THREE from 'three';

/** Where the texels of a part's square of the atlas lie on its surface. */
export interface PartTexels {
  /** Each texel's index in the atlas, row-major from the bottom row. */
  index: Int32Array;
  /** Its point and normal there, three floats each. */
  points: Float32Array;
  normals: Float32Array;
}

/**
 * The texels a part's meshes cover in a W × H atlas, where `rect` (x, y, w, h, in uv) holds their unwrap (uv1): each
 * texel whose center a triangle covers, once, with the point and normal there in `space`'s coordinates. For scripted
 * checks: the real spots of dirt left, to aim at.
 */
export function partTexels(meshes: THREE.Mesh[], space: THREE.Object3D, rect: THREE.Vector4, W: number, H: number): PartTexels {
  space.updateWorldMatrix(true, false);
  const toSpace = new THREE.Matrix4().copy(space.matrixWorld).invert();
  const seen = new Set<number>();
  const index: number[] = [];
  const points: number[] = [];
  const normals: number[] = [];
  const corner = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const bend = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const face = new THREE.Triangle();
  for (const mesh of meshes) {
    mesh.updateWorldMatrix(true, false);
    const m = new THREE.Matrix4().multiplyMatrices(toSpace, mesh.matrixWorld);
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const g = mesh.geometry;
    const pos = g.getAttribute('position');
    const nrm = g.getAttribute('normal');
    const uv1 = g.getAttribute('uv1');
    const idx = g.index;
    const count = idx ? idx.count : pos.count;
    const u = [0, 0, 0];
    const v = [0, 0, 0];
    for (let f = 0; f + 2 < count; f += 3) {
      for (let k = 0; k < 3; k++) {
        const i = idx ? idx.getX(f + k) : f + k;
        corner[k].fromBufferAttribute(pos, i).applyMatrix4(m);
        if (nrm) bend[k].fromBufferAttribute(nrm, i).applyMatrix3(nm).normalize();
        u[k] = (uv1.getX(i) * rect.z + rect.x) * W;
        v[k] = (uv1.getY(i) * rect.w + rect.y) * H;
      }
      if (!nrm) {
        face.set(corner[0], corner[1], corner[2]).getNormal(n);
        bend.forEach((b) => b.copy(n));
      }
      const det = (u[1] - u[0]) * (v[2] - v[0]) - (u[2] - u[0]) * (v[1] - v[0]);
      if (Math.abs(det) < 1e-12) continue;
      const x0 = Math.max(0, Math.floor(Math.min(u[0], u[1], u[2])));
      const x1 = Math.min(W - 1, Math.ceil(Math.max(u[0], u[1], u[2])));
      const y0 = Math.max(0, Math.floor(Math.min(v[0], v[1], v[2])));
      const y1 = Math.min(H - 1, Math.ceil(Math.max(v[0], v[1], v[2])));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const t = y * W + x;
          if (seen.has(t)) continue;
          const px = x + 0.5 - u[0];
          const py = y + 0.5 - v[0];
          const w1 = (px * (v[2] - v[0]) - (u[2] - u[0]) * py) / det;
          const w2 = ((u[1] - u[0]) * py - px * (v[1] - v[0])) / det;
          const w0 = 1 - w1 - w2;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          seen.add(t);
          index.push(t);
          p.set(0, 0, 0).addScaledVector(corner[0], w0).addScaledVector(corner[1], w1).addScaledVector(corner[2], w2);
          n.set(0, 0, 0).addScaledVector(bend[0], w0).addScaledVector(bend[1], w1).addScaledVector(bend[2], w2).normalize();
          points.push(p.x, p.y, p.z);
          normals.push(n.x, n.y, n.z);
        }
      }
    }
  }
  return { index: Int32Array.from(index), points: Float32Array.from(points), normals: Float32Array.from(normals) };
}
