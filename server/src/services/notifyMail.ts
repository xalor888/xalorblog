/**
 * SMTP 邮件通知服务（结构化三分类日志，杜绝静默吞错）
 */
import nodemailer from 'nodemailer';
import { safeEmail } from '@xalor/shared';
import { env } from '../env.js';
import { logger } from '../logger.js';

let warnedUnconfigured = false;

export function smtpReady(): boolean {
  return Boolean(env.smtp.host && env.smtp.user && env.smtp.pass && env.smtp.notifyEmail);
}

export async function sendNotify(subject: string, text: string, toOverride?: string): Promise<boolean> {
  if (!smtpReady()) {
    if (!warnedUnconfigured) {
      logger.debug('SMTP not configured; skipping email notifications');
      warnedUnconfigured = true;
    }
    return false;
  }
  const to = safeEmail(toOverride || env.smtp.notifyEmail, 120);
  if (!to) {
    logger.warn('Email notification skipped: invalid recipient');
    return false;
  }
  const cleanSubject = String(subject || '').replace(/[\r\n]+/g, ' ').slice(0, 120);
  try {
    const transporter = nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.secure,
      requireTLS: env.smtp.requireTls,
      auth: { user: env.smtp.user, pass: env.smtp.pass },
    });
    await transporter.sendMail({
      from: env.smtp.user,
      to,
      subject: cleanSubject,
      text: String(text || '').slice(0, 5000),
    });
    return true;
  } catch (err) {
    logger.warn({ err }, 'SMTP send failed');
    return false;
  }
}
