import { describe, expect, it } from 'vitest';
import { saltShaders, saltSource } from './coldShaders';

const vertex = `#version 300 es
precision highp float;
in vec3 position;
void main() {
  gl_Position = vec4(position, 1.0);
}`;

const fragment = `#version 300 es
precision highp float;
layout(location = 0) out highp vec4 pc_fragColor;
#define gl_FragColor pc_fragColor
void shade(out vec4 c) { c = vec4(1.0); }
void main() {
  shade(gl_FragColor);
}`;

describe('salting shaders for cold measurements (?cold)', () => {
  it('wraps a vertex shader in a main that moves the position only for a vertex id that never comes', () => {
    const s = saltSource(vertex, 'vertex', 42);
    expect(s.salted).toBe(true);
    expect(s.source.startsWith('#version 300 es\n#define main main_unsalted\nprecision highp float;')).toBe(true);
    expect(s.source).toContain('#undef main\nvoid main() { main_unsalted(); if (gl_VertexID == -42) gl_Position.x += 1.0; }');
  });

  it('touches a fragment shader through its first output, not a function parameter declared with out', () => {
    const s = saltSource(fragment, 'fragment', 42);
    expect(s.salted).toBe(true);
    expect(s.source).toContain('void main() { main_unsalted(); if (gl_FragCoord.x == -42.5) pc_fragColor.x += 1.0; }');
  });

  it('adds to a float output whole', () => {
    const s = saltSource(fragment.replace('highp vec4 pc_fragColor', 'float depth').replace(/gl_FragColor|pc_fragColor/g, 'depth').replace('shade(depth)', 'depth = 0.5'), 'fragment', 7);
    expect(s.source).toContain('if (gl_FragCoord.x == -7.5) depth += 1.0;');
  });

  it('leaves alone what it cannot salt safely: no #version 300 es, no main, or no output to touch', () => {
    const old = vertex.replace('#version 300 es\n', '');
    expect(saltSource(old, 'vertex', 1)).toEqual({ source: old, salted: false });
    const noMain = '#version 300 es\nfloat f() { return 1.0; }';
    expect(saltSource(noMain, 'vertex', 1)).toEqual({ source: noMain, salted: false });
    const depthOnly = '#version 300 es\nprecision highp float;\nvoid main() {}';
    expect(saltSource(depthOnly, 'fragment', 1)).toEqual({ source: depthOnly, salted: false });
  });

  it('salts what the context compiles, by the stage each shader was made for', () => {
    const sent: [object, string][] = [];
    const gl = {
      VERTEX_SHADER: 0x8b31,
      FRAGMENT_SHADER: 0x8b30,
      createShader: (type: number) => ({ type }),
      shaderSource: (shader: object, text: string) => sent.push([shader, text]),
    } as unknown as WebGL2RenderingContext;
    const counts = saltShaders(gl, 5);
    const vs = gl.createShader(gl.VERTEX_SHADER)!;
    const fs = gl.createShader(gl.FRAGMENT_SHADER)!;
    gl.shaderSource(vs, vertex);
    gl.shaderSource(fs, fragment);
    gl.shaderSource(fs, 'void main() {}');
    expect(sent[0][1]).toContain('gl_VertexID == -5');
    expect(sent[1][1]).toContain('gl_FragCoord.x == -5.5');
    expect(sent[2][1]).toBe('void main() {}');
    expect(counts).toEqual({ salt: 5, salted: 2, plain: 1 });
  });
});
