/**
 * aipay.alipay.com 启发：黑曜石极性反转带滚动监听器。
 * 平滑插值 --band-light (0→1)，同步驱动顶栏 --nav-ink / --nav-bg 自适应反色。
 */
export function mountPolarityBand(
  bandEl: HTMLElement,
  onChange?: (darkAmount: number) => void,
): () => void {
  const root = document.documentElement;
  let rafId = 0;

  const smoothstep = (e0: number, e1: number, x: number) => {
    const denom = e1 - e0;
    if (Math.abs(denom) < 1e-4) return x >= e1 ? 1 : 0;
    const t = Math.max(0, Math.min(1, (x - e0) / denom));
    return t * t * (3 - 2 * t);
  };

  const update = () => {
    const rect = bandEl.getBoundingClientRect();
    const vh = window.innerHeight || 800;
    // 顶部穿过导航栏 (72px) 时进入深色极性，底部离开导航栏时切回当前主题
    const enter = smoothstep(vh * 0.22, 48, rect.top);
    const exit = smoothstep(16, 140, rect.bottom);
    const amt = Math.min(enter, exit);
    const isSiteDark = root.dataset.theme === 'dark';

    root.style.setProperty('--band-light', amt.toFixed(3));
    if (isSiteDark || amt <= 0.005) {
      root.style.removeProperty('--nav-ink');
      root.style.removeProperty('--nav-ink-muted');
      root.style.removeProperty('--nav-bg');
      root.style.removeProperty('--nav-bg-solid');
      root.style.removeProperty('--nav-rule');
    } else {
      const r = Math.round(17 + (241 - 17) * amt);
      const g = Math.round(19 + (243 - 19) * amt);
      const b = Math.round(24 + (247 - 24) * amt);
      const mR = Math.round(95 + (152 - 95) * amt);
      const mG = Math.round(103 + (162 - 103) * amt);
      const mB = Math.round(117 + (178 - 117) * amt);
      const bgR = Math.round(245 + (5 - 245) * amt);
      const bgG = Math.round(246 + (7 - 246) * amt);
      const bgB = Math.round(248 + (10 - 248) * amt);
      root.style.setProperty('--nav-ink', `rgb(${r}, ${g}, ${b})`);
      root.style.setProperty('--nav-ink-muted', `rgb(${mR}, ${mG}, ${mB})`);
      root.style.setProperty('--nav-bg', `rgba(${bgR}, ${bgG}, ${bgB}, 0.84)`);
      root.style.setProperty('--nav-bg-solid', `rgb(${bgR}, ${bgG}, ${bgB})`);
      root.style.setProperty(
        '--nav-rule',
        `rgba(${r}, ${g}, ${b}, ${(0.10 + amt * 0.03).toFixed(3)})`,
      );
    }
    onChange?.(amt);
  };

  const onScroll = () => {
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      update();
    });
  };

  update();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  const observer = new MutationObserver(update);
  observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });

  return () => {
    cancelAnimationFrame(rafId);
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onScroll);
    observer.disconnect();
    root.style.removeProperty('--band-light');
    root.style.removeProperty('--nav-ink');
    root.style.removeProperty('--nav-ink-muted');
    root.style.removeProperty('--nav-bg');
    root.style.removeProperty('--nav-bg-solid');
    root.style.removeProperty('--nav-rule');
  };
}
