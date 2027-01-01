import type { FastifyPluginAsync } from 'fastify';
import { resolveAiConfig, resolveImageSearchConfigured, resolveWebSearchReady } from '../services/aiService.js';
import { smtpReady } from '../services/notifyMail.js';
import { fail, ok } from '../services/response.js';
import { getAllSettings, stripSecretSettings } from '../services/settings.js';
import { logger } from '../logger.js';

export const settingsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (_req, reply) => {
    try {
      const settings = await getAllSettings();
      const safe = stripSecretSettings(settings);
      const aiCfg = resolveAiConfig(settings);
      return ok(reply, {
        ...safe,
        mail_notify: smtpReady(),
        ai_llm_ready: aiCfg.ready,
        websearch_ready: resolveWebSearchReady(settings),
        imagesearch_key_configured: resolveImageSearchConfigured(settings),
        server_tz_offset_min: new Date().getTimezoneOffset(),
      });
    } catch (err) {
      logger.error({ err }, 'GET /settings failed');
      return fail(reply, '获取设置失败', 500);
    }
  });
};
