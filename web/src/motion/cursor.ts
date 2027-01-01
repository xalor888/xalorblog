/** 精细指针跟随细圈（悬停 [data-no-cursor] 时自动淡出，避免挡住卡片/二维码） */
import { prefersReducedMotion } from './lenis';

export function mountCustomCursor(dotEl: HTMLElement): () => void {
  if (
    typeof window === 'undefined' ||
    prefersReducedMotion() ||
    !window.matchMedia('(pointer: fine)').matches
  ) {
    dotEl.style.display = 'none';
    return () => {};
  }

  let tx = -100;
  let ty = -100;
  let cx = -100;
  let cy = -100;
  let active = false;
  let hiddenByZone = false;
  let rafId = 0;

  const onMove = (e: PointerEvent) => {
    tx = e.clientX;
    ty = e.clientY;
    const target = e.target as HTMLElement | null;
    hiddenByZone = Boolean(target?.closest('[data-no-cursor], input, textarea, select'));
    active = true;
    dotEl.style.opacity = hiddenByZone ? '0' : '0.6';
  };

  const onLeave = () => {
    active = false;
    dotEl.style.opacity = '0';
  };

  const tick = () => {
    cx += (tx - cx) * 0.24;
    cy += (ty - cy) * 0.24;
    if (active) {
      dotEl.style.transform = `translate3d(${cx}px, ${cy}px, 0) translate(-50%, -50%)`;
    }
    rafId = requestAnimationFrame(tick);
  };

  window.addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointerleave', onLeave);
  rafId = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(rafId);
    window.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerleave', onLeave);
  };
}
