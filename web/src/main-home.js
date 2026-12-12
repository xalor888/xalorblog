/**
 * 个人主页入口（xalor.cn）
 *
 * 与博客入口（src/main.js）共用：同一套设计系统、同一套 API 客户端与反爬通道、
 * 同一套后台路由。差异只在路由表与站点标题。
 *
 * 首屏策略：主页壳（名片/关于/友链预览/最近文章）走免票的 /api/home/summary，
 * 不等待 PoW；手记仍然要票据（gateRequired），在票据就绪后自然出现 —— 与博客一致。
 */
import { createApp } from 'vue';
import { createPinia } from 'pinia';
import { ElMessage } from 'element-plus';

import App from './App.vue';
import router from './router/home';
import { useThemeStore } from './stores/theme';
import { installReveal } from './directives/reveal';
import { ensurePass } from './utils/pass';
import { migrateLegacyKeys, migrateLegacyPrefix } from './utils/secureStorage';
import { getAuthToken, getCachedAuthUser } from './utils/authSession';

// 命令式组件（ElMessage / ElMessageBox）的主题样式必须显式引入（同博客入口，原因见 src/main.js）
import 'element-plus/es/components/message/style/css';
// message-box 的样式同样不在此引入（与 main.js 同一个理由，见那边的说明）。

import './styles/main.css';
// markdown.css 由 styles/markdown.js 按需注入，理由见 main.js 同一处说明（D6）。

migrateLegacyKeys(['xalor_cemail', 'xalor_memail', 'xalor_fp_v2']);
migrateLegacyPrefix('xalor_draft_');
getAuthToken();
getCachedAuthUser();

window.addEventListener('offline', () => {
  ElMessage.warning('网络已断开，请检查连接');
});
window.addEventListener('online', () => {
  ElMessage.success('网络已恢复');
});

let lastErrorToastAt = 0;
const ERROR_TOAST_INTERVAL = 4000;

function notifyUnexpected(reason) {
  const status = reason?.response?.status;
  if (status === 401 || status === 403) return; // 拦截器已处理，不重复提示
  if (reason?.code === 'ERR_CANCELED') return; // 主动取消，不算错误
  const now = Date.now();
  if (now - lastErrorToastAt < ERROR_TOAST_INTERVAL) return;
  lastErrorToastAt = now;
  ElMessage.error('页面遇到了一点问题，请刷新重试');
}

window.addEventListener('unhandledrejection', (e) => {
  console.error('[unhandledrejection]', e?.reason);
  notifyUnexpected(e?.reason);
});

window.addEventListener('error', (e) => {
  if (!e?.error) return;
  console.error('[uncaught error]', e.error);
  notifyUnexpected(e.error);
});

const app = createApp(App);

app.use(createPinia());
app.use(router);
installReveal(app);

app.config.errorHandler = (err) => {
  console.error('[vue error]', err);
  notifyUnexpected(err);
};

const theme = useThemeStore();
theme.apply();

try {
  app.mount('#app');
} catch (e) {
  console.error('[boot error]', e);
  const host = document.getElementById('app');
  if (host) {
    host.innerHTML = '';
    const box = document.createElement('div');
    box.setAttribute('role', 'alert');
    box.style.cssText =
      'max-width:560px;margin:96px auto;padding:24px;text-align:center;'
      + 'font:15px/1.6 system-ui,-apple-system,sans-serif;color:var(--text, currentColor);';
    const title = document.createElement('p');
    title.style.cssText = 'font-size:1.05rem;font-weight:600;margin:0 0 8px;';
    title.textContent = '页面没能启动';
    const desc = document.createElement('p');
    desc.style.cssText = 'margin:0 0 18px;opacity:.72;';
    desc.textContent = '可能是浏览器版本过旧或脚本被拦截。刷新一次通常能解决。';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '刷新页面';
    btn.style.cssText =
      'padding:9px 20px;border-radius:9px;border:1px solid rgba(128,128,128,.36);'
      + 'background:transparent;color:inherit;font:inherit;cursor:pointer;';
    btn.addEventListener('click', () => location.reload());
    box.append(title, desc, btn);
    host.appendChild(box);
  }
}

// 预热反爬安全通道（PoW 换票据）：手记接口需要它，但不阻塞首屏渲染
ensurePass().catch(() => {});
