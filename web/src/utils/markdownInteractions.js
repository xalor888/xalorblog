/**
 * Markdown 代码块的全局交互（复制按钮）。
 *
 * 为什么单独成文件：这组逻辑原本放在 `utils/markdown.js` 里，而 App.vue 又静态
 * import 它 —— 于是 `marked` + `highlight.js` + `dompurify` 整个渲染栈（约 57KB gz）
 * 被拖进了两个站的**首屏闭包**，连一行 Markdown 都不渲染的主页也要先下载它。
 * 交互本身只依赖剪贴板工具，拆出来后：
 *   - 首屏只加载这几十行；
 *   - Markdown 渲染栈只在真正渲染正文的页面（文章/手记/关于/后台编辑器）加载；
 *   - 体积预算门禁 `check-perf-budget.mjs` 钉住这条边界。
 */

import { copyText } from './clipboard';

/** 复制按钮的反馈时长（任务口径 1.6s，足够读完两个字又不至于一直挂着旧状态） */
const COPY_FEEDBACK_MS = 1600;
/** 每个按钮各自的复位定时器：连点时后一次覆盖前一次，不会留下永不归位的「已复制」 */
const copyTimers = new WeakMap();

/** 按钮回到「复制」状态（复位文案与状态标记） */
function resetCopyButton(btn) {
  btn.textContent = '复制';
  btn.classList.remove('copied', 'copy-failed');
  // 状态元素也要清空：showCopyResult 写了「代码已复制到剪贴板」，
  // 若不复位，这串文字会永久留在 role=status 里 ——
  // 读屏再次导航到该按钮时会念出这句已经过期的结果，而按钮本身早已回到「复制」。
  // 清空也必须走「先清后写」的反向操作：直接置空即可，live region 不会播报空串。
  const status = btn.parentElement?.querySelector('.code-copy-status');
  if (status) status.textContent = '';
}

/**
 * 给一个复制按钮播放结果反馈：成功显示「已复制」，失败显示「复制失败」。
 * 两种结果都必须在 1.6s 后复位 —— 失败状态挂着不消失同样会让读者以为按钮坏了。
 */
function showCopyResult(btn, okResult) {
  clearTimeout(copyTimers.get(btn));
  // 视觉反馈仍改按钮文字（鼠标用户看这里最直接），
  // 但**播报交给独立的 role=status 元素** —— 见模板里的注释。
  btn.textContent = okResult ? '已复制 ✓' : '复制失败';
  btn.classList.toggle('copied', okResult);
  btn.classList.toggle('copy-failed', !okResult);
  const status = btn.parentElement?.querySelector('.code-copy-status');
  if (status) {
    // 先清空再写入：内容相同的话 live region 不会重复播报
    status.textContent = '';
    // 用 rAF 保证两次变更被读屏视为独立事件
    requestAnimationFrame(() => {
      status.textContent = okResult ? '代码已复制到剪贴板' : '复制失败，请手动选择代码';
    });
  }
  copyTimers.set(
    btn,
    setTimeout(() => {
      copyTimers.delete(btn);
      resetCopyButton(btn);
    }, COPY_FEEDBACK_MS)
  );
}

/**
 * 全局初始化 Markdown 交互（事件委托，需在应用挂载后调用一次）：
 * - 代码块复制按钮
 */
export function initMarkdownInteractions() {
  document.addEventListener('click', async (e) => {
    // 委托在 document 上，target 理论上永远是元素；但合成事件/文档级点击可能是
    // 非元素节点，`.closest` 不存在会抛错 —— 一个复制按钮的边界不该打断整页脚本
    const el = e.target;
    if (!el || typeof el.closest !== 'function') return;
    const btn = el.closest('[data-copy]');
    if (!btn || btn.dataset.copying === '1') return; // 连点不加倍复制，也不叠定时器
    const block = btn.closest('.code-block');
    const code = block?.querySelector('pre code');
    if (!code) return;
    // 必须取代码文本的原始内容：innerText 会受白空格折叠影响（缩进全变单空格）
    const text = code.textContent ?? '';
    if (!text) return;

    btn.dataset.copying = '1';
    try {
      showCopyResult(btn, await copyText(text));
    } finally {
      btn.dataset.copying = '0';
    }
  });
}