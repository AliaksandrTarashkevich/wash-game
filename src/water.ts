import * as THREE from 'three';
import { mulberry32 } from './rand';

interface Drop {
  p: THREE.Vector3;
  v: THREE.Vector3;
  age: number;
  life: number;
  size: number;
  runoff: boolean;
}

/** The pressure-washer stream, its spray of droplets and a little mist. Coordinates are in the parent's space. */
export class Water {
  readonly group = new THREE.Group();
  private readonly drops: Drop[] = [];
  private readonly dropMesh: THREE.InstancedMesh;
  private readonly mist: THREE.Points;
  private readonly mistVel: THREE.Vector3[] = [];
  private readonly mistAge: number[] = [];
  private readonly rnd = mulberry32(13);
  private readonly tmp = new THREE.Matrix4();
  private readonly impact: THREE.Vector3;
  private readonly normal: THREE.Vector3;
  private readonly incoming: THREE.Vector3;

  constructor(start: THREE.Vector3, ctrl: THREE.Vector3, impact: THREE.Vector3, normal: THREE.Vector3, dot: THREE.Texture) {
    this.impact = impact.clone();
    this.normal = normal.clone().normalize();
    this.incoming = impact.clone().sub(ctrl).normalize();

    const curve = new THREE.QuadraticBezierCurve3(start, ctrl, impact);
    const segs = 96;
    const radial = 10;
    const core = new THREE.TubeGeometry(curve, segs, 0.0058, radial, false);
    const sheath = new THREE.TubeGeometry(curve, segs, 0.0058, radial, false);
    // Widen the stream a little toward the wall, as a real jet fans out.
    for (const [geo, k] of [[core, 1], [sheath, 2.6]] as Array<[THREE.TubeGeometry, number]>) {
      const pos = geo.attributes.position;
      const v = new THREE.Vector3();
      for (let i = 0; i <= segs; i++) {
        const c = curve.getPointAt(i / segs);
        const f = k * (0.75 + 0.7 * Math.pow(i / segs, 2));
        for (let j = 0; j <= radial; j++) {
          const idx = i * (radial + 1) + j;
          v.fromBufferAttribute(pos, idx).sub(c).multiplyScalar(f).add(c);
          pos.setXYZ(idx, v.x, v.y, v.z);
        }
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    }
    const coreMat = new THREE.MeshStandardMaterial({
      color: '#ffffff', emissive: '#d9efff', emissiveIntensity: 0.6, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.66, depthWrite: false,
    });
    const sheathMat = new THREE.MeshBasicMaterial({ color: '#eaf6ff', transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending });
    this.group.add(new THREE.Mesh(core, coreMat), new THREE.Mesh(sheath, sheathMat));

    const dropMat = new THREE.MeshStandardMaterial({
      color: '#ffffff', emissive: '#cfe8ff', emissiveIntensity: 0.45, roughness: 0.04, transparent: true, opacity: 0.88,
    });
    const count = 300;
    this.dropMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), dropMat, count);
    this.dropMesh.frustumCulled = false;
    for (let i = 0; i < count; i++) {
      const d: Drop = { p: new THREE.Vector3(), v: new THREE.Vector3(), age: 0, life: 1, size: 0.003, runoff: false };
      this.spawn(d, i < count * 0.18);
      d.age = this.rnd() * d.life;
      this.drops.push(d);
    }
    this.group.add(this.dropMesh);

    const mistCount = 90;
    const mp = new Float32Array(mistCount * 3);
    for (let i = 0; i < mistCount; i++) {
      this.mistVel.push(new THREE.Vector3());
      this.mistAge.push(this.rnd() * 1.6);
      this.respawnMist(i, mp);
    }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(mp, 3));
    this.mist = new THREE.Points(
      mg,
      new THREE.PointsMaterial({ map: dot, size: 0.09, sizeAttenuation: true, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, color: '#ffffff' }),
    );
    this.mist.frustumCulled = false;
    this.group.add(this.mist);

    // Let the spray settle so the very first frame already looks mid-wash.
    for (let i = 0; i < 90; i++) this.update(1 / 60);
  }

  private spawn(d: Drop, runoff: boolean): void {
    const r = this.rnd;
    d.runoff = runoff;
    d.age = 0;
    d.p.copy(this.impact).add(new THREE.Vector3((r() - 0.5) * 0.03, (r() - 0.5) * 0.03, 0.004));
    if (runoff) {
      d.p.y -= r() * 0.02;
      d.v.set((r() - 0.5) * 0.02, -0.15 - r() * 0.25, 0.01);
      d.life = 0.6 + r() * 0.9;
      d.size = 0.0018 + r() * 0.0025;
    } else {
      // Bounce back off the wall, mostly toward the incoming side and up.
      const back = this.normal.clone().multiplyScalar(0.35 + r() * 0.9);
      const side = this.incoming.clone().multiplyScalar(-(0.2 + r() * 0.9));
      const spread = new THREE.Vector3((r() - 0.5) * 1.4, (r() - 0.25) * 1.3, (r() - 0.5) * 0.4);
      d.v.copy(back).add(side).add(spread).multiplyScalar(0.3 + r() * 0.6);
      d.life = 0.18 + r() * 0.36;
      d.size = 0.0011 + r() * 0.0028;
    }
  }

  private respawnMist(i: number, arr: Float32Array): void {
    const r = this.rnd;
    const p = this.impact.clone().add(new THREE.Vector3((r() - 0.3) * 0.09, (r() - 0.45) * 0.09, 0.015 + r() * 0.05));
    arr[i * 3] = p.x;
    arr[i * 3 + 1] = p.y;
    arr[i * 3 + 2] = p.z;
    this.mistVel[i].set(0.02 + r() * 0.06, 0.01 + r() * 0.03, 0.02 + r() * 0.05);
    this.mistAge[i] = 0;
  }

  update(dt: number): void {
    const g = -2.4;
    const s = new THREE.Vector3();
    const q = new THREE.Quaternion();
    this.drops.forEach((d, i) => {
      d.age += dt;
      if (d.age > d.life) this.spawn(d, d.runoff);
      if (!d.runoff) d.v.y += g * dt;
      d.p.addScaledVector(d.v, dt);
      const k = 1 - Math.pow(d.age / d.life, 3);
      const stretch = d.runoff ? 2.2 : 1.0 + Math.min(1.5, d.v.length() * 0.6);
      s.set(d.size * k, d.size * k * stretch, d.size * k);
      this.tmp.compose(d.p, q, s);
      this.dropMesh.setMatrixAt(i, this.tmp);
    });
    this.dropMesh.instanceMatrix.needsUpdate = true;

    const pos = this.mist.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    for (let i = 0; i < this.mistVel.length; i++) {
      this.mistAge[i] += dt;
      if (this.mistAge[i] > 1.6) this.respawnMist(i, arr);
      arr[i * 3] += this.mistVel[i].x * dt;
      arr[i * 3 + 1] += this.mistVel[i].y * dt;
      arr[i * 3 + 2] += this.mistVel[i].z * dt;
    }
    pos.needsUpdate = true;
  }
}
