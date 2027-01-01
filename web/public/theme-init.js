// 首帧主题初始化（外部同步脚本，符合 CSP script-src 'self'，防宣纸/黑曜石闪烁）
(function () {
  try {
    var saved = localStorage.getItem('xalor_theme');
    var dark = saved === 'dark' || (saved !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var root = document.documentElement;
    if (dark) {
      root.dataset.theme = 'dark';
      root.style.backgroundColor = '#090b0f';
      root.style.color = '#f1f3f7';
    } else {
      delete root.dataset.theme;
      root.style.backgroundColor = '#f5f6f8';
      root.style.color = '#111318';
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#090b0f' : '#f5f6f8');
  } catch (e) { /* ignore storage errors */ }
})();
