import type { FastifyReply } from 'fastify';

export function ok<T>(reply: FastifyReply, data: T, message = 'ok', status = 200) {
  return reply.code(status).send({ code: 0, message, data });
}

export function fail(
  reply: FastifyReply,
  message = '请求失败',
  status = 400,
  errorCode?: string,
) {
  return reply
    .code(status)
    .send({ code: 1, message, data: null, ...(errorCode ? { errorCode } : {}) });
}

export function notFound(reply: FastifyReply, message = '资源不存在') {
  return fail(reply, message, 404, 'NOT_FOUND');
}

export function retryAfter(reply: FastifyReply, seconds: number) {
  const s = Math.max(1, Math.ceil(Number(seconds) || 60));
  reply.header('Retry-After', String(s));
  return reply;
}
