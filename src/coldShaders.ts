/**
 * Measurement only (?cold): every shader this page compiles becomes new to this machine, as on a player's very first
 * visit. Each load picks a number, and every shader gets a line that compares a built-in input with it and never comes
 * true: the picture stays the same, but the code differs from any run before, so no cache has seen it (the browser's,
 * ANGLE's, the system's Metal shader cache). A comment or an unused define would not do: ANGLE's translator drops them
 * before the driver sees the code.
 *
 * The line goes into a new main() that calls the shader's own (renamed by a define): a vertex shader's position moves
 * when gl_VertexID equals minus the number, a fragment shader's first output when gl_FragCoord.x does.
 */
export type Stage = 'vertex' | 'fragment';

/** How a shader came out: salted, or left as it was (no `#version 300 es`, or no output the line can touch). */
export type Salted = { source: string; salted: boolean };

const VERSION = /^\s*#version\s+300\s+es[^\n]*\n/;
/** A fragment output: `out vec4 name;` with a precision or a layout before it (not a function's `out` parameter). */
const OUTPUT = /\bout\s+(?:(?:highp|mediump|lowp)\s+)?(float|vec[234])\s+(\w+)\s*;/;

export function saltSource(source: string, stage: Stage, salt: number): Salted {
  const head = source.match(VERSION);
  if (!head || !/\bvoid\s+main\s*\(/.test(source)) return { source, salted: false };
  let touch: string;
  if (stage === 'vertex') touch = `if (gl_VertexID == ${-salt}) gl_Position.x += 1.0;`;
  else {
    const out = source.match(OUTPUT);
    if (!out) return { source, salted: false };
    const [, type, name] = out;
    touch = `if (gl_FragCoord.x == ${-salt}.5) ${type === 'float' ? name : `${name}.x`} += 1.0;`;
  }
  const body = source.slice(head[0].length);
  return {
    source: `${head[0]}#define main main_unsalted\n${body}\n#undef main\nvoid main() { main_unsalted(); ${touch} }\n`,
    salted: true,
  };
}

/**
 * Salts every shader the context compiles from now on with one number for this load; returns how many came out salted
 * and how many plain, to read from the console.
 */
export function saltShaders(gl: WebGL2RenderingContext, salt = 1 + Math.floor(Math.random() * 999_999)): { salt: number; salted: number; plain: number } {
  const counts = { salt, salted: 0, plain: 0 };
  const stages = new WeakMap<WebGLShader, Stage>();
  const create = gl.createShader.bind(gl);
  const source = gl.shaderSource.bind(gl);
  gl.createShader = (type: GLenum) => {
    const shader = create(type);
    if (shader) stages.set(shader, type === gl.VERTEX_SHADER ? 'vertex' : 'fragment');
    return shader;
  };
  gl.shaderSource = (shader: WebGLShader, text: string) => {
    const s = saltSource(text, stages.get(shader) ?? 'fragment', salt);
    counts[s.salted ? 'salted' : 'plain']++;
    source(shader, s.source);
  };
  return counts;
}
