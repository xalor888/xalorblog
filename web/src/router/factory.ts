import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router';
import { ref } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { cancelInflightGets } from '@/api';
import { getAdminPath, getCachedAdminPath } from '@/utils/adminPath';
import { buildAdminRoutes } from './routes-admin';

export const routeLoading = ref(false);

export function createAppRouter(opts: {
  siteRoutes: RouteRecordRaw[];
  notFoundRoute: RouteRecordRaw;
  siteLabel: string;
}) {
  const router = createRouter({
    history: createWebHashHistory(),
    routes: [...opts.siteRoutes, opts.notFoundRoute],
    scrollBehavior(to, _from, savedPosition) {
      if (savedPosition) return savedPosition;
      if (to.hash) return { el: to.hash, top: 80, behavior: 'smooth' };
      return { top: 0 };
    },
  });

  let adminInjectedKey = '';

  router.beforeEach(async (to) => {
    routeLoading.value = true;
    cancelInflightGets('route-change');

    // 支持直接访问 /<adminKey>/... 时按需拉取并动态注册管理路由
    const firstSeg = to.path.split('/').filter(Boolean)[0] || '';
    const cachedKey = getCachedAdminPath();
    if (cachedKey && adminInjectedKey !== cachedKey) {
      for (const r of buildAdminRoutes(cachedKey)) router.addRoute(r);
      adminInjectedKey = cachedKey;
      if (firstSeg === cachedKey) return { path: to.fullPath, replace: true };
    } else if (!cachedKey && /^[a-zA-Z0-9_-]{6,16}$/.test(firstSeg) && to.matched.some((m) => String(m.name || '').endsWith('not-found'))) {
      const realKey = await getAdminPath();
      if (realKey && adminInjectedKey !== realKey) {
        for (const r of buildAdminRoutes(realKey)) router.addRoute(r);
        adminInjectedKey = realKey;
        if (firstSeg === realKey) return { path: to.fullPath, replace: true };
      }
    }

    if (to.meta.requiresAuth) {
      const auth = useAuthStore();
      if (!auth.isLoggedIn) {
        const key = getCachedAdminPath() || (await getAdminPath());
        return key ? `/${key}/login` : '/';
      }
    }
    return true;
  });

  router.afterEach((to) => {
    routeLoading.value = false;
    const title = to.meta.title ? `${String(to.meta.title)} · ${opts.siteLabel}` : opts.siteLabel;
    document.title = title;
  });

  router.onError(() => {
    routeLoading.value = false;
  });

  return router;
}
