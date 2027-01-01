/**
 * 油画笔触渐进合成（Canvas 2D 多尺度笔触渲染，基于自有图片源，无需 WebGL）。
 * 按 4 档由粗到细的旋转短笔触铺陈底画，随后配合 rack-focus 对焦淡出到高清原图。
 */
export function renderOilPainting(
  canvas: HTMLCanvasElement,
  imgSrc: string,
  opts: { onReady?: () => void } = {},
): () => void {
  let cancelled = false;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.decoding = 'async';

  img.onload = () => {
    if (cancelled) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(260, Math.min(720, Math.round(rect.width || 480)));
    const h = Math.max(200, Math.round(w * (img.naturalHeight / Math.max(1, img.naturalWidth))));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const sample = document.createElement('canvas');
    sample.width = w;
    sample.height = h;
    const sCtx = sample.getContext('2d');
    if (!sCtx) return;
    sCtx.drawImage(img, 0, 0, w, h);
    const pixels = sCtx.getImageData(0, 0, w, h).data;

    // 柔和底色铺底
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--paper-wash').trim() || '#e9e6de';
    ctx.fillRect(0, 0, w, h);

    // 4 档粗→细短笔触（模拟油画刮刀叠加肌理）
    const passes = [
      { size: 22, count: 420, alpha: 0.72 },
      { size: 12, count: 780, alpha: 0.80 },
      { size: 6, count: 1250, alpha: 0.85 },
      { size: 3.5, count: 1100, alpha: 0.82 },
    ];

    let passIdx = 0;
    const drawPass = () => {
      if (cancelled) return;
      const pass = passes[passIdx];
      if (!pass) {
        opts.onReady?.();
        return;
      }
      for (let i = 0; i < pass.count; i++) {
        const x = Math.random() * w;
        const y = Math.random() * h;
        const px = Math.min(w - 1, Math.max(0, Math.floor(x)));
        const py = Math.min(h - 1, Math.max(0, Math.floor(y)));
        const idx = (py * w + px) * 4;
        const r = pixels[idx];
        const g = pixels[idx + 1];
        const b = pixels[idx + 2];

        // 依据局部亮度方向略微倾斜笔触
        const nIdx = (py * w + Math.min(w - 1, px + 2)) * 4;
        const l1 = r * 0.299 + g * 0.587 + b * 0.114;
        const l2 = pixels[nIdx] * 0.299 + pixels[nIdx + 1] * 0.587 + pixels[nIdx + 2] * 0.114;
        const angle = (l2 - l1) * 0.025 + (Math.random() - 0.5) * 0.45 - 0.35;

        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.globalAlpha = pass.alpha;
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.beginPath();
        ctx.roundRect(-pass.size * 0.7, -pass.size * 0.24, pass.size * 1.4, pass.size * 0.48, pass.size * 0.2);
        ctx.fill();
        ctx.restore();
      }
      passIdx += 1;
      if (passIdx < passes.length) requestAnimationFrame(drawPass);
      else opts.onReady?.();
    };
    requestAnimationFrame(drawPass);
  };

  img.onerror = () => {
    opts.onReady?.();
  };
  img.src = imgSrc;

  return () => {
    cancelled = true;
  };
}
