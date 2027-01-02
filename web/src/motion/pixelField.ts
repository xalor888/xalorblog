/**
 * aipay.alipay.com pixel-blast 启发：原生轻量 WebGL Bayer 4×4 有序抖动点阵场，
 * 支持点击涟漪扩散，用于主页黑曜石章节背景（零 Three.js 体积）。
 */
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
uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_click;
uniform float u_click_time;

float bayer4(vec2 p) {
  vec2 m = mod(floor(p), 4.0);
  float i = m.x + m.y * 4.0;
  float v = 0.0;
  if (i == 0.0) v = 0.0;
  else if (i == 1.0) v = 8.0;
  else if (i == 2.0) v = 2.0;
  else if (i == 3.0) v = 10.0;
  else if (i == 4.0) v = 12.0;
  else if (i == 5.0) v = 4.0;
  else if (i == 6.0) v = 14.0;
  else if (i == 7.0) v = 6.0;
  else if (i == 8.0) v = 3.0;
  else if (i == 9.0) v = 11.0;
  else if (i == 10.0) v = 1.0;
  else if (i == 11.0) v = 9.0;
  else if (i == 12.0) v = 15.0;
  else if (i == 13.0) v = 7.0;
  else if (i == 14.0) v = 13.0;
  else v = 5.0;
  return v / 16.0;
}

float wave(vec2 p, float t) {
  return 0.5 + 0.25 * sin(p.x * 2.1 + t * 0.4) * cos(p.y * 1.9 - t * 0.28)
       + 0.25 * sin(length(p - vec2(0.2, -0.1)) * 3.4 - t * 0.45);
}

void main() {
  float cell = 10.0;
  vec2 gid = floor(gl_FragCoord.xy / cell);
  vec2 cuv = (gid * cell + cell * 0.5) / u_res;
  vec2 p = (cuv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0);

  float field = wave(p * 1.8, u_time) * 0.52;

  // 点击涟漪
  float age = u_time - u_click_time;
  if (age > 0.0 && age < 2.2) {
    float d = distance(cuv, u_click);
    float ring = exp(-abs(d - age * 0.34) * 28.0) * (1.0 - age / 2.2);
    field += ring * 0.85;
  }

  float mask = step(bayer4(gid) * 0.85 + 0.22, field);
  vec2 local = fract(gl_FragCoord.xy / cell) - 0.5;
  float dot = smoothstep(0.22, 0.08, length(local));

  // 文字区柔暗遮罩：边缘保留点阵呼吸感，左中内容区保持低干扰高可读性
  float textCalm = smoothstep(0.18, 0.72, distance(cuv, vec2(0.32, 0.52)));
  float edgeBoost = mix(0.32, 1.0, textCalm);

  // 琥珀朱砂微光与冷丝灰点交替（显式 premultiplied alpha，避免 WebGL 默认混合过亮）
  vec3 ivory = vec3(0.90, 0.93, 0.97);
  vec3 seal = vec3(0.89, 0.47, 0.34);
  vec3 col = mix(ivory, seal, smoothstep(0.58, 0.95, field));
  float outA = mask * dot * 0.11 * edgeBoost;
  gl_FragColor = vec4(col * outA, outA);
}
`;

export function mountPixelField(canvas: HTMLCanvasElement): () => void {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: false });
  if (!gl) return () => {};

  const make = (type: number, src: string) => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  };
  const vs = make(gl.VERTEX_SHADER, VERT_SRC);
  const fs = make(gl.FRAGMENT_SHADER, FRAG_SRC);
  const prog = gl.createProgram();
  if (!vs || !fs || !prog) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    if (prog) gl.deleteProgram(prog);
    return () => {};
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return () => {};
  }
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, 'a_pos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const uRes = gl.getUniformLocation(prog, 'u_res');
  const uTime = gl.getUniformLocation(prog, 'u_time');
  const uClick = gl.getUniformLocation(prog, 'u_click');
  const uClickTime = gl.getUniformLocation(prog, 'u_click_time');

  let clickX = 0.5;
  let clickY = 0.5;
  let clickTime = -10;
  let rafId = 0;
  let visible = true;
  let dead = false;
  const start = performance.now();

  const onClick = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    clickX = (e.clientX - rect.left) / Math.max(1, rect.width);
    clickY = 1 - (e.clientY - rect.top) / Math.max(1, rect.height);
    clickTime = (performance.now() - start) * 0.001;
  };
  canvas.parentElement?.addEventListener('pointerdown', onClick, { passive: true });

  const draw = () => {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(10, Math.floor(rect.width * dpr));
    const h = Math.max(10, Math.floor(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(uRes, w, h);
    gl.uniform1f(uTime, (performance.now() - start) * 0.001);
    gl.uniform2f(uClick, clickX, clickY);
    gl.uniform1f(uClickTime, clickTime);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  };

  const tick = () => {
    if (dead || !visible) {
      rafId = 0;
      return;
    }
    draw();
    rafId = requestAnimationFrame(tick);
  };

  const startLoop = () => {
    if (!dead && visible && !rafId) rafId = requestAnimationFrame(tick);
  };

  const io = new IntersectionObserver((entries) => {
    visible = entries.some((en) => en.isIntersecting);
    if (visible) startLoop();
  }, { rootMargin: '120px' });
  io.observe(canvas);
  startLoop();

  return () => {
    dead = true;
    cancelAnimationFrame(rafId);
    io.disconnect();
    canvas.parentElement?.removeEventListener('pointerdown', onClick);
    gl.deleteBuffer(buf);
    gl.deleteProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
  };
}
