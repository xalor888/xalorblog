import type { RouteRecordRaw } from 'vue-router';

export const blogSiteRoutes: RouteRecordRaw[] = [
  {
    path: '/',
    component: () => import('@/views/site/Layout.vue'),
    children: [
      { path: '', name: 'blog-home', component: () => import('@/views/site/Home.vue') },
      { path: 'articles', name: 'articles', component: () => import('@/views/site/ArticleList.vue'), meta: { title: '文章' } },
      { path: 'article/:slug', name: 'article-detail', component: () => import('@/views/site/ArticleDetail.vue'), meta: { title: '文章详情' } },
      { path: 'archive', name: 'archive', component: () => import('@/views/site/Archive.vue'), meta: { title: '归档' } },
      { path: 'tags', name: 'tags', component: () => import('@/views/site/Tags.vue'), meta: { title: '标签' } },
      { path: 'about', name: 'about', component: () => import('@/views/site/About.vue'), meta: { title: '关于' } },
      { path: 'links', name: 'links', component: () => import('@/views/site/Links.vue'), meta: { title: '友链' } },
      { path: 'messages', name: 'messages', component: () => import('@/views/site/Messages.vue'), meta: { title: '留言板' } },
      { path: 'bookmarks', name: 'bookmarks', component: () => import('@/views/site/Bookmarks.vue'), meta: { title: '收藏' } },
      { path: 'history', name: 'history', component: () => import('@/views/site/History.vue'), meta: { title: '阅读历史' } },
    ],
  },
];

export const blogNotFoundRoute: RouteRecordRaw = {
  path: '/:pathMatch(.*)*',
  component: () => import('@/views/site/Layout.vue'),
  children: [
    { path: '', name: 'blog-not-found', component: () => import('@/views/site/NotFound.vue'), meta: { title: '未找到页面' } },
  ],
};
