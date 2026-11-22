import { defineConfig, loadEnv } from 'vite';
import vue from '@vitejs/plugin-vue';
import AutoImport from 'unplugin-auto-import/vite';
import Components from 'unplugin-vue-components/vite';
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers';
import { fileURLToPath, URL } from 'node:url';

// 动态 API 前缀：与后端 API_PREFIX 保持一致（生产建议改为随机字符串）
// 注意：必须用 loadEnv 读取 .env 文件（process.env 拿不到 .env 的变量），
// 否则前端配置的 VITE_API_PREFIX 不会生效
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const API_PREFIX = env.VITE_API_PREFIX || '/api';
  // 开发服务器默认仅监听回环地址。确需局域网调试时显式设置
  // VITE_DEV_HOST=0.0.0.0，并配合主机防火墙与 VITE_DEV_ALLOWED_HOSTS。
  const DEV_HOST = env.VITE_DEV_HOST || '127.0.0.1';
  const DEV_ALLOWED_HOSTS = String(env.VITE_DEV_ALLOWED_HOSTS || '')
    .split(',')
    .map((host) => host.trim())
    .filter(Boolean);
  // 构建期默认盐；运行时闸门挑战会下发服务端 ENC_SALT 覆盖
  const ENC_SALT = env.VITE_ENC_SALT || 'xalor-content-v1';
  // 开发/预览服务器的 API 反代目标。默认本机 127.0.0.1:3000；
  // 需要对着真实数据调 UI 时，用 VITE_API_PROXY_TARGET=https://blog.xalor.cn 指向生产
  const API_PROXY_TARGET = env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:3000';
  // 反代到生产时改写 Origin/Referer 为目标源：生产 refererRequired 校验写请求必须同源，
  // 否则本地页（127.0.0.1）发过去的 POST（如换票据）会被判成跨域来源而拒绝。
  // 反代本机后端时保持空对象，不画蛇添足。
  const proxyOrigin = /^https?:\/\//i.test(API_PROXY_TARGET) ? new URL(API_PROXY_TARGET).origin : '';
  const isLocalTarget = /127\.0\.0\.1|localhost/i.test(proxyOrigin);
  const proxyHeaders = isLocalTarget || !proxyOrigin ? {} : { Origin: proxyOrigin, Referer: `${proxyOrigin}/` };

  return {
    plugins: [
      vue(),
      // Element Plus 按需引入：ElMessage/ElMessageBox 等 API 与 el-* 组件自动导入
      AutoImport({
        resolvers: [ElementPlusResolver()],
        dts: false,
      }),
      Components({
        resolvers: [ElementPlusResolver()],
        dts: false,
      }),
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    define: {
      'import.meta.env.VITE_API_PREFIX': JSON.stringify(API_PREFIX),
      'import.meta.env.VITE_ENC_SALT': JSON.stringify(ENC_SALT),
    },
    server: {
      port: 5173,
      host: DEV_HOST,
      ...(DEV_ALLOWED_HOSTS.length ? { allowedHosts: DEV_ALLOWED_HOSTS } : {}),
      proxy: {
        [API_PREFIX]: {
          target: API_PROXY_TARGET,
          changeOrigin: true,
          headers: proxyHeaders,
        },
        '/uploads': {
          target: API_PROXY_TARGET,
          changeOrigin: true,
          headers: proxyHeaders,
        },
      },
    },
    // vite preview 不继承 server.proxy：不补的话 npm run preview 下 /api 会落进
    // SPA fallback 返回 index.html，本地验证生产构建时所有接口静默失败
    preview: {
      port: 4173,
      proxy: {
        [API_PREFIX]: {
          target: API_PROXY_TARGET,
          changeOrigin: true,
          headers: proxyHeaders,
        },
        '/uploads': {
          target: API_PROXY_TARGET,
          changeOrigin: true,
          headers: proxyHeaders,
        },
      },
    },
    build: {
      // 构建清单：check-perf-budget.mjs 用它解析「每个入口/后台首屏」的
      // 完整 chunk 闭包（HTML 里只列 modulepreload，动态路由 chunk 不在其中）。
      manifest: true,
      target: 'es2020',
      // terser 混淆：生产代码压缩 + 剥离注释与 console（构建期剥离比运行时 anti-debug
      // 钩子更彻底——即使反调试被绕过，控制台也无任何输出可利用）
      minify: 'terser',
      terserOptions: {
        compress: {
          drop_console: true,
          passes: 2,
        },
        format: {
          comments: false,
        },
      },
      cssMinify: true,
      sourcemap: false,
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        // 双入口多页：index.html = 博客（blog.xalor.cn），home.html = 个人主页（xalor.cn）。
        // 两者共用同一份 assets（后台 chunk 只构建一份，两边引用），
        // 部署时由 nginx 按域名决定根文件（见 deploy/nginx.conf.example）。
        input: {
          index: fileURLToPath(new URL('./index.html', import.meta.url)),
          home: fileURLToPath(new URL('./home.html', import.meta.url)),
        },
        output: {
          // 只固定框架 vendor。**不要**把 markdown 栈手工分组：把它设成
          // `markdown: ['marked', 'highlight.js', 'dompurify']` 会让 Rollup 把
          // CJS 互操作 helper 也放进那个 chunk，两个入口为此静态 import 整个
          // 渲染栈（实测两个入口首屏各多 27.8KB gz），连不渲染正文的主页也要下载。
          // 交给 Rollup 按真实动态 import 切分，渲染栈只随文章/手记/后台编辑器加载。
          manualChunks: {
            vendor: ['vue', 'vue-router', 'pinia'],
          },
        },
      },
    },
  };
});
