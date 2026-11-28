/**
 * 按需注入正文排版样式（D6）。
 *
 * `markdown.css` 曾经被两个入口静态 import，于是博客首页与个人主页（都不渲染正文）
 * 每次都要先下载 12.1KB gz 的 `.markdown-body` / `.hljs-*` 规则。
 * 把它改成显式注入后，首屏 CSS 只剩真正用到的部分。
 *
 * 为什么用 JS 动态 import 而不是在 `<style scoped>` 里 `@import`：
 * - `@import` 在 scoped 样式里仍会被提到全局，且会阻塞该组件 chunk；
 * - 动态 import 与组件 chunk 同生命周期，进入正文页才下载，离开后浏览器缓存复用。
 *
 * 幂等：多个组件同时调用只注入一次（模块级 promise 缓存）。
 * 非阻塞：调用方不需要 await —— 样式加载完成前正文用系统默认排版，不会空白。
 */

let injected = null;

/** 注入正文样式（重复调用无副作用） */
export function ensureMarkdownStyles() {
  if (!injected) {
    injected = import('./markdown.css').catch((e) => {
      // 加载失败时允许下次重试，而不是把失败永久缓存住
      injected = null;
      throw e;
    });
  }
  return injected;
}
