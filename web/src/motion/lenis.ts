/** Lenis 平滑滚动单例（遵循 prefers-reduced-motion，可安全启停） */
import type Lenis from 'lenis';

let instance: Lenis | null = null;
let rafId = 0;
let mountGen = 0;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

export async function mountLenis(onScroll?: (scrollY: number) => void): Promise<Lenis | null> {
  if (typeof window === 'undefined' || prefersReducedMotion()) return null;
  if (instance) return instance;
  const gen = ++mountGen;

  const { default: LenisCtor } = await import('lenis');
  if (gen !== mountGen) return null;
  const lenis = new LenisCtor({
    lerp: 0.09,
    smoothWheel: true,
    syncTouch: false,
  });
  instance = lenis;

  if (onScroll) {
    lenis.on('scroll', (e: { scroll: number }) => onScroll(e.scroll));
  }

  const loop = (time: number) => {
    if (!instance) return;
    instance.raf(time);
    rafId = requestAnimationFrame(loop);
  };
  rafId = requestAnimationFrame(loop);
  return lenis;
}

export function getLenis(): Lenis | null {
  return instance;
}

export function scrollToTarget(target: string | number | HTMLElement): void {
  if (instance) {
    instance.scrollTo(target, { duration: 1.05 });
    return;
  }
  if (typeof target === 'number') {
    window.scrollTo({ top: target, behavior: 'smooth' });
  } else if (typeof target === 'string') {
    document.querySelector(target)?.scrollIntoView({ behavior: 'smooth' });
  } else {
    target.scrollIntoView({ behavior: 'smooth' });
  }
}

export function destroyLenis(): void {
  mountGen += 1;
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  instance?.destroy();
  instance = null;
}
