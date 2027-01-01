import { getDb, schema } from '../db/client.js';
import { logger } from '../logger.js';

export async function logAudit(entry: {
  userId?: number | null;
  username?: string;
  action: string;
  detail?: string;
  ip?: string;
  fp?: string;
}): Promise<void> {
  try {
    await getDb().insert(schema.auditLogs).values({
      user_id: entry.userId ?? 0,
      username: String(entry.username || 'system').slice(0, 50),
      action: String(entry.action || '').slice(0, 120),
      detail: String(entry.detail || '').slice(0, 200),
      ip: String(entry.ip || '').slice(0, 64),
      fp: String(entry.fp || '').slice(0, 128),
    });
  } catch (err) {
    logger.warn({ err, action: entry.action }, 'Failed writing audit log');
  }
}
