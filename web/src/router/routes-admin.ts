import type { RouteRecordRaw } from 'vue-router';

export function buildAdminRoutes(adminKey: string): RouteRecordRaw[] {
  return [
    {
      path: `/${adminKey}/login`,
      name: 'admin-login',
      component: () => import('@/views/admin/Login.vue'),
      meta: { title: '后台登录', isAdmin: true },
    },
    {
      path: `/${adminKey}`,
      component: () => import('@/views/admin/Layout.vue'),
      meta: { requiresAuth: true, isAdmin: true },
      redirect: `/${adminKey}/dashboard`,
      children: [
        { path: 'dashboard', name: 'admin-dashboard', component: () => import('@/views/admin/Dashboard.vue'), meta: { title: '概览' } },
        { path: 'articles', name: 'admin-articles', component: () => import('@/views/admin/ArticleManage.vue'), meta: { title: '文章管理' } },
        { path: 'articles/new', name: 'admin-article-new', component: () => import('@/views/admin/ArticleEdit.vue'), meta: { title: '新建文章' } },
        { path: 'articles/:id', name: 'admin-article-edit', component: () => import('@/views/admin/ArticleEdit.vue'), meta: { title: '编辑文章' } },
        { path: 'notes', name: 'admin-notes', component: () => import('@/views/admin/NoteManage.vue'), meta: { title: '手记管理' } },
        { path: 'notes/new', name: 'admin-note-new', component: () => import('@/views/admin/NoteEdit.vue'), meta: { title: '新建手记' } },
        { path: 'notes/:id', name: 'admin-note-edit', component: () => import('@/views/admin/NoteEdit.vue'), meta: { title: '编辑手记' } },
        { path: 'projects', name: 'admin-projects', component: () => import('@/views/admin/ProjectManage.vue'), meta: { title: '项目展示' } },
        { path: 'home-settings', name: 'admin-home-settings', component: () => import('@/views/admin/HomeSettings.vue'), meta: { title: '主页与名片' } },
        { path: 'categories', name: 'admin-categories', component: () => import('@/views/admin/CategoryManage.vue'), meta: { title: '分类管理' } },
        { path: 'tags', name: 'admin-tags', component: () => import('@/views/admin/TagManage.vue'), meta: { title: '标签管理' } },
        { path: 'comments', name: 'admin-comments', component: () => import('@/views/admin/CommentManage.vue'), meta: { title: '评论审核' } },
        { path: 'messages', name: 'admin-messages', component: () => import('@/views/admin/MessageManage.vue'), meta: { title: '留言审核' } },
        { path: 'links', name: 'admin-links', component: () => import('@/views/admin/LinkManage.vue'), meta: { title: '友链管理' } },
        { path: 'images', name: 'admin-images', component: () => import('@/views/admin/ImageManage.vue'), meta: { title: '媒体库' } },
        { path: 'security', name: 'admin-security', component: () => import('@/views/admin/SecurityManage.vue'), meta: { title: '安全中心' } },
        { path: 'audit', name: 'admin-audit', component: () => import('@/views/admin/AuditManage.vue'), meta: { title: '审计日志' } },
        { path: 'ai-studio', name: 'admin-ai-studio', component: () => import('@/views/admin/AiStudio.vue'), meta: { title: 'AI 工作台' } },
        { path: 'ai-usage', name: 'admin-ai-usage', component: () => import('@/views/admin/AiUsage.vue'), meta: { title: 'AI 用量' } },
        { path: 'settings', name: 'admin-settings', component: () => import('@/views/admin/Settings.vue'), meta: { title: '站点设置' } },
      ],
    },
  ];
}
