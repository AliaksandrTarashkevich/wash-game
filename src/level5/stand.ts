import * as THREE from 'three';
import { TABLE } from '../props';
import { STAND } from './places';

/**
 * The dish stand in the middle of the turntable: a turned maple plinth, and on it two round wooden lips that slide in
 * and out to hold each dish upright by its rim (the mug, lying on its side, rests on them). Turntable space.
 */
export interface Stand {
  group: THREE.Group;
  /** The plinth, for the hit test and the reach bake. */
  plinth: THREE.Mesh;
  /** The lips, front and back; their z is where they hold. */
  lips: [THREE.Mesh, THREE.Mesh];
}

/** Light maple with a few darker growth lines, drawn on a small canvas and repeated. */
function mapleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#d6ab78';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 40; i++) {
    const y = (i * 256) / 40 + Math.sin(i * 1.7) * 3;
    ctx.strokeStyle = i % 3 ? 'rgba(150, 100, 55, 0.18)' : 'rgba(120, 75, 35, 0.3)';
    ctx.lineWidth = 1 + (i % 4 === 0 ? 1.5 : 0);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(85, y + 4 * Math.sin(i), 170, y - 4 * Math.cos(i), 256, y);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function buildStand(): Stand {
  const group = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ map: mapleTexture(), roughness: 0.55 });
  // A turned puck: a soft bevel at the foot and a rounded top edge.
  const R = STAND.r;
  const H = STAND.top;
  const profile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(R - 0.01, 0),
    new THREE.Vector2(R, 0.008),
    new THREE.Vector2(R + 0.006, H * 0.55),
    new THREE.Vector2(R - 0.004, H - 0.006),
    new THREE.Vector2(R - 0.014, H),
    new THREE.Vector2(0, H),
  ];
  const plinth = new THREE.Mesh(new THREE.LatheGeometry(profile, 64), wood);
  plinth.position.y = TABLE.H;
  const lipGeo = new THREE.CapsuleGeometry(STAND.lipR, STAND.lipLen - 2 * STAND.lipR, 6, 20).rotateZ(Math.PI / 2);
  const lip = () => {
    const m = new THREE.Mesh(lipGeo, wood);
    m.position.y = TABLE.H + H + STAND.lipR * 0.7;
    return m;
  };
  const lips: [THREE.Mesh, THREE.Mesh] = [lip(), lip()];
  for (const m of [plinth, ...lips]) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  group.add(plinth, ...lips);
  return { group, plinth, lips };
}
