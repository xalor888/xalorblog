import { createAppRouter } from './factory';
import { blogNotFoundRoute, blogSiteRoutes } from './routes-site-blog';

export default createAppRouter({
  siteRoutes: blogSiteRoutes,
  notFoundRoute: blogNotFoundRoute,
  siteLabel: 'Xalor的小站',
});
