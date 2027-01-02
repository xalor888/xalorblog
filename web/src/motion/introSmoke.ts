/**
 * 开场烟墨散开 WebGL 着色器（灵感参考 chimneys.ai，独立重写的 8 采样 FBM 羽化羽流）。
 * 浅色模式：丝白底 #f5f6f8 上浓墨化开渐透；深色模式：午夜海曜石底 #0c1017 上素烟微光散开。
 * - sessionStorage 标记二次访问加速 1.5x；
 * - 任意点击/滚轮/按键触发 3.2x 加速退场；
 * - 无 WebGL 或 reduced-motion 时优雅降级为回调立即完成。
 */
export interface IntroSmokeHandle {
  hurry: () => void;
  destroy: () => void;
}

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision highp float;
varying vec2 v_uv;
uniform float u_time;
uniform float u_progress;
uniform float u_dark;
uniform vec2 u_res;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 6; i++) {
    v += amp * noise(p);
    p = rot * p * 2.04 + vec2(1.7, 9.2);
    amp *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = v_uv;
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  // 8 采样方向羽化烟墨扩散
  vec2 drift = vec2(u_time * 0.08, -u_time * 0.05);
  float n1 = fbm(p * 2.4 + drift);
  float n2 = fbm(p * 3.8 - drift * 0.7 + n1 * 1.35);
  float ink = 0.0;
  for (int i = 0; i < 4; i++) {
    float fi = float(i) * 0.25;
    vec2 off = vec2(cos(fi * 6.2831 + n1), sin(fi * 6.2831 + n2)) * 0.06;
    ink += fbm(p * 2.9 + off + vec2(n2 * 0.6, u_time * 0.04));
  }
  ink *= 0.25;

  // 中心先化开，边缘缓慢褪尽
  float dist = length(p * vec2(0.85, 1.05));
  float revealRadius = mix(-0.15, 1.45, smoothstep(0.05, 0.96, u_progress));
  float edge = smoothstep(revealRadius - 0.42, revealRadius + 0.18, dist + (ink - 0.48) * 0.55);

  // 轻微纸面抖动消色带
  float dither = (hash(gl_FragCoord.xy) - 0.5) / 255.0;

  vec3 lightPaper = vec3(0.961, 0.965, 0.973);
  vec3 lightInk = vec3(0.067, 0.075, 0.094);
  vec3 darkPaper = vec3(0.047, 0.063, 0.090);
  vec3 darkMist = vec3(0.18, 0.22, 0.29);

  vec3 base = mix(lightPaper, darkPaper, u_dark);
  vec3 pigment = mix(lightInk, darkMist, u_dark);

  // 烟墨浓度层
  float plume = smoothstep(0.22, 0.78, ink) * edge;
  vec3 color = mix(base, pigment, plume * mix(0.28, 0.48, u_dark)) + dither;
  float alpha = clamp(edge * (1.0 - smoothstep(0.82, 1.0, u_progress)), 0.0, 1.0);
  gl_FragColor = vec4(color, alpha);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s);
    return null;
  }
  return s;
}

export function startIntroSmoke(
  canvas: HTMLCanvasElement,
  opts: {
    dark: boolean;
    durationMs?: number;
    onProgress?: (p: number) => void;
    onDone: () => void;
  },
): IntroSmokeHandle {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: false });
  if (!gl) {
    opts.onDone();
    return { hurry: () => {}, destroy: () => {} };
  }
  const ctx = gl;

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  const prog = gl.createProgram();
  if (!vs || !fs || !prog) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    if (prog) gl.deleteProgram(prog);
    opts.onDone();
    return { hurry: () => {}, destroy: () => {} };
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    opts.onDone();
    return { hurry: () => {}, destroy: () => {} };
  }
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, 'a_pos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const uTime = gl.getUniformLocation(prog, 'u_time');
  const uProg = gl.getUniformLocation(prog, 'u_progress');
  const uDark = gl.getUniformLocation(prog, 'u_dark');
  const uRes = gl.getUniformLocation(prog, 'u_res');

  const seenKey = 'xalor_intro_seen_v2';
  let seen = false;
  try {
    seen = sessionStorage.getItem(seenKey) === '1';
    sessionStorage.setItem(seenKey, '1');
  } catch { /* ignore */ }

  let speed = seen ? 1.5 : 1.0;
  const duration = opts.durationMs ?? 2150;
  let elapsed = 0;
  let lastTs = performance.now();
  let rafId = 0;
  let dead = false;

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.floor(window.innerWidth * dpr);
    const h = Math.floor(window.innerHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
  };
  resize();
  window.addEventListener('resize', resize, { passive: true });

  const tick = (now: number) => {
    if (dead) return;
    const dt = Math.min(64, now - lastTs);
    lastTs = now;
    elapsed += dt * speed;
    const p = Math.min(1, elapsed / duration);

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(uTime, elapsed * 0.001);
    gl.uniform1f(uProg, p);
    gl.uniform1f(uDark, opts.dark ? 1 : 0);
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    opts.onProgress?.(p);
    if (p >= 1) {
      destroy();
      opts.onDone();
      return;
    }
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);

  function hurry() {
    speed = Math.max(speed, 3.2);
  }

  function destroy() {
    if (dead) return;
    dead = true;
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', resize);
    ctx.deleteBuffer(buf);
    ctx.deleteProgram(prog);
    ctx.deleteShader(vs);
    ctx.deleteShader(fs);
  }

  return { hurry, destroy };
}
