import { createAppRouter } from './factory';
import { homeNotFoundRoute, homeSiteRoutes } from './routes-site-home';

export default createAppRouter({
  siteRoutes: homeSiteRoutes,
  notFoundRoute: homeNotFoundRoute,
  siteLabel: 'Xalor',
});
