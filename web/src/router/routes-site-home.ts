import type { RouteRecordRaw } from 'vue-router';

export const homeSiteRoutes: RouteRecordRaw[] = [
  {
    path: '/',
    component: () => import('@/views/home/Layout.vue'),
    children: [
      { path: '', name: 'home-index', component: () => import('@/views/home/Home.vue') },
      { path: 'notes', name: 'home-notes', component: () => import('@/views/home/Notes.vue'), meta: { title: '手记' } },
      { path: 'notes/:id', name: 'home-note-detail', component: () => import('@/views/home/NoteDetail.vue'), meta: { title: '手记' } },
      { path: 'card', name: 'home-card', component: () => import('@/views/home/Card.vue'), meta: { title: '名片' } },
    ],
  },
];

export const homeNotFoundRoute: RouteRecordRaw = {
  path: '/:pathMatch(.*)*',
  component: () => import('@/views/home/Layout.vue'),
  children: [
    { path: '', name: 'home-not-found', component: () => import('@/views/home/NotFound.vue'), meta: { title: '未找到页面' } },
  ],
};
