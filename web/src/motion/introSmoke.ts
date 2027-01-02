/**
 * 开场烟墨散开 WebGL 着色器（独立重写 8 采样 FBM 羽化羽流）。
 * 严格时序：
 * - [0.00, 0.44]：100% 不透明纸面/曜石底色 + 微动墨烟，绝不泄露下方主页；
 * - [0.44, 1.00]：烟墨自中心向外羽化散开，顺滑揭示主页内容；
 * - 任意点击/滚轮/按键触发 3.2× 加速退场；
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

  vec2 drift = vec2(u_time * 0.075, -u_time * 0.045);
  float n1 = fbm(p * 2.3 + drift);
  float n2 = fbm(p * 3.6 - drift * 0.65 + n1 * 1.25);
  float ink = 0.0;
  for (int i = 0; i < 4; i++) {
    float fi = float(i) * 0.25;
    vec2 off = vec2(cos(fi * 6.2831 + n1), sin(fi * 6.2831 + n2)) * 0.055;
    ink += fbm(p * 2.8 + off + vec2(n2 * 0.55, u_time * 0.04));
  }
  ink *= 0.25;

  // 前 46% 保持完全不透明（零提前闪现主页），后段由中心羽化拨开
  float dist = length(p * vec2(0.85, 1.05));
  float partT = smoothstep(0.46, 0.98, u_progress);
  float revealRadius = mix(-0.42, 1.62, partT);
  float edge = u_progress < 0.46
    ? 1.0
    : smoothstep(revealRadius - 0.34, revealRadius + 0.16, dist + (ink - 0.48) * 0.48);

  float dither = (hash(gl_FragCoord.xy) - 0.5) / 255.0;

  vec3 lightPaper = vec3(0.961, 0.965, 0.973);
  vec3 lightInk = vec3(0.067, 0.075, 0.094);
  vec3 darkPaper = vec3(0.047, 0.063, 0.090);
  vec3 darkMist = vec3(0.18, 0.22, 0.29);

  vec3 base = mix(lightPaper, darkPaper, u_dark);
  vec3 pigment = mix(lightInk, darkMist, u_dark);

  // 书写期间边缘淡雾呼吸，中心留出干净纸面承载手写签名
  float centerQuiet = smoothstep(0.12, 0.65, dist);
  float plumeAmp = mix(mix(0.14, 0.26, centerQuiet), mix(0.32, 0.46, u_dark), partT);
  float plume = smoothstep(0.24, 0.78, ink) * edge;
  vec3 color = mix(base, pigment, plume * plumeAmp) + dither;
  float alpha = u_progress < 0.46
    ? 1.0
    : clamp(edge * (1.0 - smoothstep(0.86, 1.0, u_progress)), 0.0, 1.0);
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
    onFirstFrame?: () => void;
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

  const seenKey = 'xalor_intro_seen_v3';
  let seen = false;
  try {
    seen = sessionStorage.getItem(seenKey) === '1';
    sessionStorage.setItem(seenKey, '1');
  } catch { /* ignore */ }

  let speed = seen ? 1.38 : 1.0;
  const duration = opts.durationMs ?? 2900;
  let elapsed = 0;
  let lastTs = performance.now();
  let rafId = 0;
  let dead = false;
  let firstFrameSent = false;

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

    if (!firstFrameSent) {
      firstFrameSent = true;
      opts.onFirstFrame?.();
    }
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
