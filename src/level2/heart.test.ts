import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MeshHit } from '../spray/meshHit';
import { decalPlace } from '../surprise/decal';
import { fromPigFrame, PIG_HEART, pigHeart } from './heart';

/** A round pig: a ball 0.36 m across its middle, standing turned on the table, and a fence post by it that is no part. */
function pig(turn: number) {
  const place = { origin: [0.1, 0.12, 0.05] as const, turn };
  const root = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.36, 48, 32));
  body.scale.set(1, 0.8, 1.6);
  body.position.copy(fromPigFrame(place, 0, 0.42, -0.1));
  body.rotation.y = turn;
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.6, 0.05));
  post.position.copy(fromPigFrame(place, 0.6, 0.3, -0.14));
  root.add(body, post);
  root.updateMatrixWorld(true);
  const hits = new MeshHit(
    [
      { mesh: body, key: 'back' },
      { mesh: post, key: null },
    ],
    root,
  );
  return { place, hits };
}

describe('the pig heart', () => {
  it('lies on the left flank, facing out to the left, upright, past whatever is no part of the pig', () => {
    const turn = THREE.MathUtils.degToRad(-60);
    const { place, hits } = pig(turn);
    const heart = pigHeart(hits, place, new THREE.Texture())!;
    expect(heart).not.toBeNull();
    const left = fromPigFrame(place, 1, 0, 0).sub(fromPigFrame(place, 0, 0, 0));
    expect(heart.normal.dot(left)).toBeGreaterThan(0.9);
    expect(heart.up.y).toBeGreaterThan(0.95);
    expect(heart.up.dot(heart.normal)).toBeCloseTo(0);
    // On the body's skin at the heart's height, not on the post in front of it.
    expect(heart.center.y).toBeCloseTo(place.origin[1] + PIG_HEART.at[1], 2);
    expect(heart.center.distanceTo(fromPigFrame(place, 0, 0.42, -0.1))).toBeLessThan(0.4);
  });

  it('reaches no further than the flank: the far side of the pig stays clear', () => {
    const { place, hits } = pig(0.4);
    const heart = pigHeart(hits, place, new THREE.Texture())!;
    const far = fromPigFrame(place, -0.36, PIG_HEART.at[1], PIG_HEART.at[2]);
    expect(Math.abs(decalPlace(heart, far).out)).toBeGreaterThan(PIG_HEART.depth);
  });
});
