import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Stream } from './stream';

const middle = (s: Stream) => (s.mesh.material as THREE.ShaderMaterial).uniforms.uP1.value as THREE.Vector3;

describe('Stream', () => {
  const nozzle = new THREE.Vector3(0, 1, 2);
  const target = new THREE.Vector3(0, 1, 0);

  it('bulges a little above the straight line by itself', () => {
    const s = new Stream();
    s.update(1 / 60, nozzle, target, true, false);
    expect(middle(s).toArray()).toEqual([0, 1 + 0.05 * 2, 1]);
  });

  it('bends through a control point when given one: the arc of a lob', () => {
    const s = new Stream();
    const control = new THREE.Vector3(0, 1.6, 1);
    s.update(1 / 60, nozzle, target, true, false, control);
    expect(middle(s).toArray()).toEqual([0, 1.6, 1]);
    // The water comes down onto the target along the arc, not along the straight line.
    expect(s.incoming(new THREE.Vector3()).y).toBeLessThan(-0.5);
  });
});
