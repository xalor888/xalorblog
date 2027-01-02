import { defineConfig, loadEnv } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const API_PREFIX = env.VITE_API_PREFIX || '/api';
  const DEV_HOST = env.VITE_DEV_HOST || '127.0.0.1';
  const DEV_ALLOWED_HOSTS = String(env.VITE_DEV_ALLOWED_HOSTS || '')
    .split(',')
    .map((host) => host.trim())
    .filter(Boolean);
  const ENC_SALT = env.VITE_ENC_SALT || 'xalor-content-v1';
  const API_PROXY_TARGET = env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:3000';
  const proxyOrigin = /^https?:\/\//i.test(API_PROXY_TARGET) ? new URL(API_PROXY_TARGET).origin : '';
  const isLocalTarget = /127\.0\.0\.1|localhost/i.test(proxyOrigin);
  const proxyHeaders = isLocalTarget || !proxyOrigin ? {} : { Origin: proxyOrigin, Referer: `${proxyOrigin}/` };

  return {
    plugins: [vue(), tailwindcss()],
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
        '/share': {
          target: API_PROXY_TARGET,
          changeOrigin: true,
          headers: proxyHeaders,
        },
      },
    },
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
        '/share': {
          target: API_PROXY_TARGET,
          changeOrigin: true,
          headers: proxyHeaders,
        },
      },
    },
    build: {
      manifest: true,
      target: 'es2020',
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
      chunkSizeWarningLimit: 700,
      rollupOptions: {
        input: {
          index: fileURLToPath(new URL('./index.html', import.meta.url)),
          home: fileURLToPath(new URL('./home.html', import.meta.url)),
        },
        output: {
          manualChunks: {
            vendor: ['vue', 'vue-router', 'pinia'],
          },
        },
      },
    },
  };
});
