// 首帧主题与开场遮罩初始化（外部同步脚本，符合 CSP script-src 'self'，杜绝闪烁与开场前内容泄露）
(function () {
  try {
    var saved = localStorage.getItem('xalor_theme');
    var dark = saved === 'dark' || (saved !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var root = document.documentElement;
    var bg = dark ? '#0c1017' : '#f5f6f8';
    var fg = dark ? '#f1f3f7' : '#111318';
    if (dark) {
      root.dataset.theme = 'dark';
      root.style.backgroundColor = bg;
      root.style.color = fg;
    } else {
      delete root.dataset.theme;
      root.style.backgroundColor = bg;
      root.style.color = fg;
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', bg);

    // 仅在主页入口启用首帧纯色开场幕布，直到 IntroOverlay 挂载并接管
    var skipIntro = /[?&]intro=0(&|$)/.test(location.search)
      || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      || location.pathname.indexOf('index.html') >= 0
      || (location.hash && location.hash !== '#' && location.hash !== '#/');
    if (!skipIntro) {
      root.dataset.introPending = '1';
      // 兜底：若脚本异常未能挂载，2.5s 后自动撤除幕布不锁死页面
      setTimeout(function () {
        if (root.dataset.introPending) delete root.dataset.introPending;
        var v = document.getElementById('intro-boot-veil');
        if (v && v.parentNode) v.parentNode.removeChild(v);
      }, 2600);
    }
  } catch (e) { /* ignore storage errors */ }
})();
