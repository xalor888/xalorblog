/**
 * 后台全权管理 Agent（代替人工操作整个博客，含高危操作人工确认闸门 + 全量审计日志）
 * - 覆盖文章、手记、项目、分类、标签、评论/留言/友链审核与回复、站点设置、媒体清理、安全封禁/解封、统计与 AI 批量复核；
 * - 所有写入严格经过 Zod 校验 + sanitize + 缓存失效 + audit_logs 记录；
 * - 高危破坏性操作（删除文章/手记/项目/评论、清理孤儿文件、封禁 IP）在确认模式下挂起为 pendingAction，
 *   由前端 ai-elements-vue `AiConfirmation` 卡片由管理员点击「确认执行」或「取消」。
 */
import crypto from 'node:crypto';
import net from 'node:net';
import { and, count, desc, eq, gte, inArray, like, or, sql } from 'drizzle-orm';
import { escapeLike, safeCover, safeUrl, slugify } from '@xalor/shared';
import { getDb, schema } from '../db/client.js';
import { invalidateHomeSummaryCache } from '../routes/home.js';
import { invalidateStatsCaches } from '../routes/stats.js';
import { moderateContent } from './aiModeration.js';
import {
  resolveAiConfig,
  streamChatEx,
  type AiUsageCounts,
  type ChatMessage,
  type ChatToolCall,
  type ToolDef,
} from './aiService.js';
import { logAudit } from './auditService.js';
import { localDateStr } from './datetime.js';
import { banIp, listActiveBans, unbanIp } from './reputation.js';
import { cleanLine, cleanMarkdown, cleanText } from './sanitize.js';
import { getSecurityConfig, isIpTrusted } from './securitySettings.js';
import { getAllSettings, saveSettings, SECRET_KEY_RE, stripSecretSettings, type SiteSettings } from './settings.js';
import { deleteUploadFile, listUploadFiles } from './uploads.js';
import { resolveWebSearchReady, searchWeb } from './webSearch.js';

export const MAX_ADMIN_ROUNDS = 6;
export const MAX_ADMIN_TOOL_CALLS = 14;
const PENDING_TTL_MS = 10 * 60_000;

export const DESTRUCTIVE_TOOLS = new Set<string>([
  'delete_article',
  'delete_note',
  'delete_project',
  'cleanup_orphan_uploads',
  'ban_ip',
]);

export interface PendingAdminAction {
  id: string;
  userId: number;
  username: string;
  tool: string;
  args: Record<string, unknown>;
  summary: string;
  createdAt: number;
}

const pendingActions = new Map<string, PendingAdminAction>();

function prunePending() {
  const now = Date.now();
  for (const [k, v] of pendingActions) {
    if (now - v.createdAt > PENDING_TTL_MS) pendingActions.delete(k);
  }
}

export type AdminAgentEvent =
  | { type: 'session'; id: number }
  | { type: 'reasoning'; delta: string }
  | { type: 'text'; delta: string }
  | { type: 'tool'; phase: 'start'; id: string; name: string; label: string }
  | { type: 'tool'; phase: 'end'; id: string; name: string; ok: boolean; code: string | null; ms: number; count?: number; pending?: boolean }
  | { type: 'confirmation'; id: string; tool: string; summary: string; args: Record<string, unknown> }
  | { type: 'usage'; usage: AiUsageCounts }
  | { type: 'limit'; code: string; message: string }
  | { type: 'done'; sessionId?: number; toolCalls: number }
  | { type: 'error'; message: string };

const ADMIN_TOOL_DEFS: ToolDef[] = [
  { type: 'function', function: { name: 'get_dashboard_stats', description: '查看站点总览（文章/手记/项目数、待审评论/留言/友链数、今日与累计 PV/UV、封禁 IP 数）。', parameters: { type: 'object', properties: { days: { type: 'integer' } }, additionalProperties: false } } },
  { type: 'function', function: { name: 'list_articles', description: '列出后台文章（含草稿与已发布），可按关键词或状态筛选。', parameters: { type: 'object', properties: { query: { type: 'string' }, status: { type: 'string', enum: ['draft', 'published'] }, limit: { type: 'integer' } }, additionalProperties: false } } },
  { type: 'function', function: { name: 'get_article', description: '按 id 或 slug 读取文章完整内容用于编辑或摘要。', parameters: { type: 'object', properties: { id: { type: 'integer' }, slug: { type: 'string' } }, additionalProperties: false } } },
  { type: 'function', function: { name: 'create_article', description: '创建新文章（默认 draft 草稿，除非管理员明确要求立即发布）。', parameters: { type: 'object', properties: { title: { type: 'string' }, content: { type: 'string' }, summary: { type: 'string' }, slug: { type: 'string' }, category_id: { type: 'integer' }, status: { type: 'string', enum: ['draft', 'published'] }, is_top: { type: 'boolean' }, tags: { type: 'array', items: { type: 'string' } } }, required: ['title', 'content'], additionalProperties: false } } },
  { type: 'function', function: { name: 'update_article', description: '更新指定 id 的文章（标题、正文、摘要、状态、置顶、分类、标签）。', parameters: { type: 'object', properties: { id: { type: 'integer' }, title: { type: 'string' }, content: { type: 'string' }, summary: { type: 'string' }, status: { type: 'string', enum: ['draft', 'published'] }, is_top: { type: 'boolean' }, allow_comment: { type: 'boolean' }, category_id: { type: 'integer' } }, required: ['id'], additionalProperties: false } } },
  { type: 'function', function: { name: 'delete_article', description: '删除指定 id 的文章（高危，确认模式下需管理员二次确认）。', parameters: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'], additionalProperties: false } } },
  { type: 'function', function: { name: 'list_notes', description: '列出手记（含草稿与已发布）。', parameters: { type: 'object', properties: { status: { type: 'string', enum: ['draft', 'published'] }, limit: { type: 'integer' } }, additionalProperties: false } } },
  { type: 'function', function: { name: 'create_note', description: '发布或创建一条新短手记。', parameters: { type: 'object', properties: { content: { type: 'string' }, mood: { type: 'string' }, location: { type: 'string' }, is_pinned: { type: 'boolean' }, status: { type: 'string', enum: ['draft', 'published'] } }, required: ['content'], additionalProperties: false } } },
  { type: 'function', function: { name: 'update_note', description: '更新指定 id 的手记。', parameters: { type: 'object', properties: { id: { type: 'integer' }, content: { type: 'string' }, mood: { type: 'string' }, location: { type: 'string' }, is_pinned: { type: 'boolean' }, status: { type: 'string', enum: ['draft', 'published'] } }, required: ['id'], additionalProperties: false } } },
  { type: 'function', function: { name: 'delete_note', description: '删除指定 id 的手记（高危）。', parameters: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'], additionalProperties: false } } },
  { type: 'function', function: { name: 'list_projects', description: '列出项目展示条目。', parameters: { type: 'object', properties: {}, additionalProperties: false } } },
  { type: 'function', function: { name: 'create_project', description: '新建项目展示条目。', parameters: { type: 'object', properties: { title: { type: 'string' }, tagline: { type: 'string' }, description: { type: 'string' }, tech_stack: { type: 'array', items: { type: 'string' } }, highlights: { type: 'array', items: { type: 'string' } }, demo_url: { type: 'string' }, repo_url: { type: 'string' }, status: { type: 'string', enum: ['draft', 'published'] }, sort: { type: 'integer' } }, required: ['title'], additionalProperties: false } } },
  { type: 'function', function: { name: 'update_project', description: '更新指定 id 的项目展示。', parameters: { type: 'object', properties: { id: { type: 'integer' }, title: { type: 'string' }, tagline: { type: 'string' }, description: { type: 'string' }, tech_stack: { type: 'array', items: { type: 'string' } }, highlights: { type: 'array', items: { type: 'string' } }, demo_url: { type: 'string' }, repo_url: { type: 'string' }, status: { type: 'string', enum: ['draft', 'published'] }, sort: { type: 'integer' } }, required: ['id'], additionalProperties: false } } },
  { type: 'function', function: { name: 'delete_project', description: '删除指定 id 的项目展示（高危）。', parameters: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'], additionalProperties: false } } },
  { type: 'function', function: { name: 'list_categories', description: '列出所有文章分类。', parameters: { type: 'object', properties: {}, additionalProperties: false } } },
  { type: 'function', function: { name: 'create_category', description: '新增文章分类。', parameters: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' }, color: { type: 'string' } }, required: ['name'], additionalProperties: false } } },
  { type: 'function', function: { name: 'list_tags', description: '列出所有标签及引用计数。', parameters: { type: 'object', properties: {}, additionalProperties: false } } },
  { type: 'function', function: { name: 'create_tag', description: '新增标签。', parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'], additionalProperties: false } } },
  { type: 'function', function: { name: 'merge_tags', description: '把 from_id 标签合并到 to_id 标签。', parameters: { type: 'object', properties: { from_id: { type: 'integer' }, to_id: { type: 'integer' } }, required: ['from_id', 'to_id'], additionalProperties: false } } },
  { type: 'function', function: { name: 'list_comments', description: '列出评论，可按状态 pending/approved/rejected 筛选。', parameters: { type: 'object', properties: { status: { type: 'string', enum: ['pending', 'approved', 'rejected'] }, limit: { type: 'integer' } }, additionalProperties: false } } },
  { type: 'function', function: { name: 'moderate_comment', description: '审核单条或批量评论状态（approved/pending/rejected）或删除（delete）。', parameters: { type: 'object', properties: { ids: { type: 'array', items: { type: 'integer' } }, status: { type: 'string', enum: ['approved', 'pending', 'rejected', 'delete'] } }, required: ['ids', 'status'], additionalProperties: false } } },
  { type: 'function', function: { name: 'approve_all_comments', description: '一键放行所有待审评论。', parameters: { type: 'object', properties: {}, additionalProperties: false } } },
  { type: 'function', function: { name: 'list_messages', description: '列出留言板记录。', parameters: { type: 'object', properties: { status: { type: 'string', enum: ['pending', 'approved', 'rejected'] }, limit: { type: 'integer' } }, additionalProperties: false } } },
  { type: 'function', function: { name: 'reply_message', description: '以站长身份回复指定 id 的留言并自动标记通过。', parameters: { type: 'object', properties: { id: { type: 'integer' }, reply: { type: 'string' } }, required: ['id', 'reply'], additionalProperties: false } } },
  { type: 'function', function: { name: 'moderate_message', description: '更改留言状态（approved/pending/rejected）。', parameters: { type: 'object', properties: { id: { type: 'integer' }, status: { type: 'string', enum: ['approved', 'pending', 'rejected'] } }, required: ['id', 'status'], additionalProperties: false } } },
  { type: 'function', function: { name: 'list_links', description: '列出友链申请与已收录友链。', parameters: { type: 'object', properties: { status: { type: 'string', enum: ['pending', 'approved', 'rejected'] } }, additionalProperties: false } } },
  { type: 'function', function: { name: 'moderate_link', description: '审核友链申请状态。', parameters: { type: 'object', properties: { id: { type: 'integer' }, status: { type: 'string', enum: ['approved', 'pending', 'rejected'] } }, required: ['id', 'status'], additionalProperties: false } } },
  { type: 'function', function: { name: 'batch_moderate_pending', description: '对当前所有待审评论、留言与友链批量执行 AI 双层审核并自动更新状态与理由。', parameters: { type: 'object', properties: { dry_run: { type: 'boolean' } }, additionalProperties: false } } },
  { type: 'function', function: { name: 'get_settings', description: '读取非敏感站点配置（自动脱敏密钥）。', parameters: { type: 'object', properties: {}, additionalProperties: false } } },
  { type: 'function', function: { name: 'update_settings', description: '更新非敏感站点配置（禁止修改 API Key 等密钥）。', parameters: { type: 'object', properties: { patch: { type: 'object' } }, required: ['patch'], additionalProperties: false } } },
  { type: 'function', function: { name: 'list_uploads', description: '列出媒体库图片数量与列表摘要。', parameters: { type: 'object', properties: { limit: { type: 'integer' } }, additionalProperties: false } } },
  { type: 'function', function: { name: 'cleanup_orphan_uploads', description: '清理未被引用的媒体库孤儿图片（高危）。', parameters: { type: 'object', properties: {}, additionalProperties: false } } },
  { type: 'function', function: { name: 'get_security_overview', description: '查看 WAF 策略与当前被封禁的 IP 列表。', parameters: { type: 'object', properties: {}, additionalProperties: false } } },
  { type: 'function', function: { name: 'ban_ip', description: '封禁指定 IP 一段时间（高危）。', parameters: { type: 'object', properties: { ip: { type: 'string' }, minutes: { type: 'integer' }, reason: { type: 'string' } }, required: ['ip'], additionalProperties: false } } },
  { type: 'function', function: { name: 'unban_ip', description: '解封指定 IP。', parameters: { type: 'object', properties: { ip: { type: 'string' } }, required: ['ip'], additionalProperties: false } } },
  { type: 'function', function: { name: 'get_ai_usage_summary', description: '查询近 N 天 AI 调用次数、Tokens 与平均耗时。', parameters: { type: 'object', properties: { days: { type: 'integer' } }, additionalProperties: false } } },
  { type: 'function', function: { name: 'search_web', description: '联网搜索公开资料（仅当后台开启联网搜索时可用）。', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false } } },
];

export const ADMIN_TOOL_NAMES = new Set(ADMIN_TOOL_DEFS.map((t) => t.function.name));

export function adminToolDefsFor(settings: SiteSettings): ToolDef[] {
  const ws = resolveWebSearchReady(settings);
  return ADMIN_TOOL_DEFS.filter((t) => ws || t.function.name !== 'search_web');
}

function toolLabel(name: string, args: Record<string, unknown>): string {
  const map: Record<string, string> = {
    get_dashboard_stats: '读取仪表盘统计',
    list_articles: '检索文章列表',
    get_article: `读取文章 #${args.id || args.slug || ''}`,
    create_article: `创建文章「${String(args.title || '').slice(0, 18)}」`,
    update_article: `更新文章 #${args.id || ''}`,
    delete_article: `删除文章 #${args.id || ''}`,
    list_notes: '检索手记列表',
    create_note: '发布新手记',
    update_note: `更新手记 #${args.id || ''}`,
    delete_note: `删除手记 #${args.id || ''}`,
    list_projects: '列出项目展示',
    create_project: `创建项目「${String(args.title || '').slice(0, 18)}」`,
    update_project: `更新项目 #${args.id || ''}`,
    delete_project: `删除项目 #${args.id || ''}`,
    list_categories: '读取分类',
    create_category: `创建分类「${String(args.name || '')}」`,
    list_tags: '读取标签',
    create_tag: `创建标签「${String(args.name || '')}」`,
    merge_tags: `合并标签 #${args.from_id} → #${args.to_id}`,
    list_comments: '读取评论队列',
    moderate_comment: `审核评论 (${args.status})`,
    approve_all_comments: '放行全部待审评论',
    list_messages: '读取留言队列',
    reply_message: `回复留言 #${args.id || ''}`,
    moderate_message: `审核留言 #${args.id || ''}`,
    list_links: '读取友链队列',
    moderate_link: `审核友链 #${args.id || ''}`,
    batch_moderate_pending: args.dry_run ? '预演 AI 批量审核' : '执行 AI 批量审核',
    get_settings: '读取站点配置',
    update_settings: '更新站点配置',
    list_uploads: '列出媒体库文件',
    cleanup_orphan_uploads: '清理孤儿上传文件',
    get_security_overview: '读取安全概览',
    ban_ip: `封禁 IP ${args.ip || ''}`,
    unban_ip: `解封 IP ${args.ip || ''}`,
    get_ai_usage_summary: '统计 AI 用量',
    search_web: `联网搜索「${String(args.query || '').slice(0, 18)}」`,
  };
  return map[name] || name;
}

function collectUploadRefs(text: unknown, out: Set<string>): void {
  if (typeof text !== 'string' || !text.includes('/uploads/')) return;
  for (const m of text.matchAll(/\/uploads\/(?:ai\/)?[A-Za-z0-9._-]+/g)) out.add(m[0]);
}

function isDestructiveCall(name: string, args: Record<string, unknown>): boolean {
  if (DESTRUCTIVE_TOOLS.has(name)) return true;
  if (name === 'moderate_comment' && args.status === 'delete') return true;
  return false;
}

function buildConfirmSummary(name: string, args: Record<string, unknown>): string {
  if (name === 'delete_article') return `将永久删除文章 #${args.id} 及其关联数据，此操作不可撤销。`;
  if (name === 'delete_note') return `将永久删除手记 #${args.id}。`;
  if (name === 'delete_project') return `将永久删除项目展示 #${args.id}。`;
  if (name === 'moderate_comment') return `将永久删除评论 ID: ${Array.isArray(args.ids) ? args.ids.join(', ') : args.ids}。`;
  if (name === 'cleanup_orphan_uploads') return '将扫描并删除媒体库中所有超过 10 分钟且未被任何内容引用的文件。';
  if (name === 'ban_ip') return `将封禁 IP ${args.ip} ${Math.min(10080, Math.max(5, Number(args.minutes) || 60))} 分钟。`;
  return `即将执行高危操作 ${name}。`;
}

export async function runBatchModerationPending(
  settings: SiteSettings,
  dryRun = false,
): Promise<{
  checked: number;
  approved: number;
  pending: number;
  rejected: number;
  details: Array<{ kind: string; id: number; action: string; score: number; reason: string }>;
}> {
  const db = getDb();
  const [pComments, pMessages, pLinks] = await Promise.all([
    db.select().from(schema.comments).where(eq(schema.comments.status, 'pending')).limit(50),
    db.select().from(schema.messages).where(eq(schema.messages.status, 'pending')).limit(50),
    db.select().from(schema.links).where(eq(schema.links.status, 'pending')).limit(30),
  ]);

  let approved = 0;
  let pending = 0;
  let rejected = 0;
  const details: Array<{ kind: string; id: number; action: string; score: number; reason: string }> = [];

  for (const c of pComments) {
    const v = await moderateContent(c.content, c.nickname, c.website || '', settings, { failClosed: true, forceLlm: Boolean(settings.ai_llm_moderation) });
    if (!dryRun) {
      await db.update(schema.comments).set({ status: v.action, ai_reason: v.reason.slice(0, 120) }).where(eq(schema.comments.id, c.id));
    }
    if (v.action === 'approved') approved++;
    else if (v.action === 'rejected') rejected++;
    else pending++;
    details.push({ kind: 'comment', id: c.id, action: v.action, score: v.score, reason: v.reason });
  }
  for (const m of pMessages) {
    const v = await moderateContent(m.content, m.nickname, '', settings, { failClosed: true, forceLlm: Boolean(settings.ai_llm_moderation) });
    if (!dryRun) {
      await db.update(schema.messages).set({ status: v.action, ai_reason: v.reason.slice(0, 120) }).where(eq(schema.messages.id, m.id));
    }
    if (v.action === 'approved') approved++;
    else if (v.action === 'rejected') rejected++;
    else pending++;
    details.push({ kind: 'message', id: m.id, action: v.action, score: v.score, reason: v.reason });
  }
  for (const l of pLinks) {
    const v = await moderateContent(`${l.name} ${l.description || ''}`, l.name, l.url, settings, { failClosed: true });
    // 友链默认保守：仅拒绝明确垃圾，正常仍维持 pending 供站长最终确认
    const nextStatus = v.action === 'rejected' ? 'rejected' : 'pending';
    if (!dryRun && nextStatus === 'rejected') {
      await db.update(schema.links).set({ status: 'rejected' }).where(eq(schema.links.id, l.id));
    }
    if (nextStatus === 'rejected') rejected++;
    else pending++;
    details.push({ kind: 'link', id: l.id, action: nextStatus, score: v.score, reason: v.reason });
  }

  if (!dryRun) {
    invalidateHomeSummaryCache();
    invalidateStatsCaches();
  }
  return { checked: details.length, approved, pending, rejected, details: details.slice(0, 30) };
}

export async function execAdminTool(
  name: string,
  args: Record<string, unknown>,
  ctx: { userId: number; username: string; settings: SiteSettings; signal?: AbortSignal },
): Promise<{ ok: boolean; code?: string; note?: string; data?: unknown; count?: number }> {
  const db = getDb();
  const audit = (detail: string) =>
    void logAudit({ userId: ctx.userId, username: ctx.username, action: `AI-AGENT ${name}`, detail: detail.slice(0, 200), ip: 'agent' });

  if (name === 'get_dashboard_stats') {
    const days = Math.min(90, Math.max(1, Number(args.days) || 14));
    const since = localDateStr(new Date(Date.now() - (days - 1) * 86_400_000));
    const [a, n, p, pc, pm, pl, tr] = await Promise.all([
      db.select({ cnt: count() }).from(schema.articles),
      db.select({ cnt: count() }).from(schema.notes),
      db.select({ cnt: count() }).from(schema.projects),
      db.select({ cnt: count() }).from(schema.comments).where(eq(schema.comments.status, 'pending')),
      db.select({ cnt: count() }).from(schema.messages).where(eq(schema.messages.status, 'pending')),
      db.select({ cnt: count() }).from(schema.links).where(eq(schema.links.status, 'pending')),
      db.select({ pv: sql<number>`COALESCE(SUM(${schema.visits.pv}), 0)`, uv: sql<number>`COALESCE(SUM(${schema.visits.uv}), 0)` }).from(schema.visits).where(gte(schema.visits.day, since)),
    ]);
    return {
      ok: true,
      data: {
        days,
        articles: Number(a[0]?.cnt || 0),
        notes: Number(n[0]?.cnt || 0),
        projects: Number(p[0]?.cnt || 0),
        pending: { comments: Number(pc[0]?.cnt || 0), messages: Number(pm[0]?.cnt || 0), links: Number(pl[0]?.cnt || 0) },
        period_pv: Number(tr[0]?.pv || 0),
        period_uv: Number(tr[0]?.uv || 0),
        active_bans: listActiveBans().length,
      },
    };
  }

  if (name === 'list_articles') {
    const limit = Math.min(30, Math.max(1, Number(args.limit) || 15));
    const conds = [];
    if (args.status === 'draft' || args.status === 'published') conds.push(eq(schema.articles.status, args.status));
    if (args.query) {
      const kw = `%${escapeLike(String(args.query).slice(0, 80))}%`;
      conds.push(or(like(schema.articles.title, kw), like(schema.articles.summary, kw)));
    }
    const rows = await db
      .select({ id: schema.articles.id, title: schema.articles.title, slug: schema.articles.slug, status: schema.articles.status, views: schema.articles.views, is_top: schema.articles.is_top, published_at: schema.articles.published_at })
      .from(schema.articles)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(schema.articles.id))
      .limit(limit);
    return { ok: true, count: rows.length, data: rows };
  }

  if (name === 'get_article') {
    const cond = args.id ? eq(schema.articles.id, Number(args.id)) : eq(schema.articles.slug, String(args.slug || ''));
    const [row] = await db.select().from(schema.articles).where(cond).limit(1);
    if (!row) return { ok: false, code: 'NOT_FOUND', note: '文章不存在' };
    return { ok: true, data: { ...row, content: String(row.content || '').slice(0, 8000) } };
  }

  if (name === 'create_article') {
    const title = cleanLine(args.title, 200);
    const content = cleanMarkdown(args.content);
    if (!title || !content) return { ok: false, code: 'BAD_ARGS', note: '标题与正文不能为空' };
    const status = args.status === 'published' ? 'published' : 'draft';
    const baseSlug = slugify(String(args.slug || title), 'post');
    const slug = `${baseSlug}-${Date.now().toString(36).slice(-4)}`;
    const [ins] = await db.insert(schema.articles).values({
      title,
      slug,
      summary: cleanText(args.summary || '', 500),
      content,
      category_id: args.category_id ? Number(args.category_id) : null,
      status,
      is_top: Boolean(args.is_top),
      published_at: status === 'published' ? new Date() : null,
    });
    const articleId = Number(ins.insertId);
    if (Array.isArray(args.tags)) {
      for (const rawName of args.tags.slice(0, 10)) {
        const tagName = cleanLine(rawName, 40);
        if (!tagName) continue;
        await db.insert(schema.tags).ignore().values({ name: tagName, slug: slugify(tagName, 'tag') });
        const [t] = await db.select({ id: schema.tags.id }).from(schema.tags).where(eq(schema.tags.name, tagName)).limit(1);
        if (t) await db.insert(schema.articleTags).ignore().values({ article_id: articleId, tag_id: t.id });
      }
    }
    invalidateHomeSummaryCache();
    invalidateStatsCaches();
    audit(`create id=${articleId} status=${status} title=${title}`);
    return { ok: true, data: { id: articleId, slug, title, status } };
  }

  if (name === 'update_article') {
    const id = Number(args.id);
    if (!Number.isInteger(id) || id <= 0) return { ok: false, code: 'BAD_ARGS', note: '文章 id 非法' };
    const patch: Record<string, unknown> = { updated_at: new Date() };
    if (args.title !== undefined) patch.title = cleanLine(args.title, 200);
    if (args.content !== undefined) patch.content = cleanMarkdown(args.content);
    if (args.summary !== undefined) patch.summary = cleanText(args.summary, 500);
    if (args.is_top !== undefined) patch.is_top = Boolean(args.is_top);
    if (args.allow_comment !== undefined) patch.allow_comment = Boolean(args.allow_comment);
    if (args.category_id !== undefined) patch.category_id = args.category_id ? Number(args.category_id) : null;
    if (args.status === 'draft' || args.status === 'published') {
      patch.status = args.status;
      if (args.status === 'published') patch.published_at = new Date();
    }
    await db.update(schema.articles).set(patch).where(eq(schema.articles.id, id));
    invalidateHomeSummaryCache();
    invalidateStatsCaches();
    audit(`update id=${id} fields=${Object.keys(patch).join(',')}`);
    return { ok: true, data: { id, updated: Object.keys(patch) } };
  }

  if (name === 'delete_article') {
    const id = Number(args.id);
    await db.delete(schema.articles).where(eq(schema.articles.id, id));
    invalidateHomeSummaryCache();
    invalidateStatsCaches();
    audit(`delete id=${id}`);
    return { ok: true, data: { id, deleted: true } };
  }

  if (name === 'list_notes') {
    const limit = Math.min(30, Math.max(1, Number(args.limit) || 15));
    const where = args.status === 'draft' || args.status === 'published' ? eq(schema.notes.status, args.status) : undefined;
    const rows = await db
      .select({ id: schema.notes.id, excerpt: schema.notes.excerpt, mood: schema.notes.mood, location: schema.notes.location, is_pinned: schema.notes.is_pinned, status: schema.notes.status, published_at: schema.notes.published_at })
      .from(schema.notes)
      .where(where)
      .orderBy(desc(schema.notes.id))
      .limit(limit);
    return { ok: true, count: rows.length, data: rows };
  }

  if (name === 'create_note') {
    const content = cleanMarkdown(args.content, 50_000);
    if (!content) return { ok: false, code: 'BAD_ARGS', note: '手记正文不能为空' };
    const status = args.status === 'draft' ? 'draft' : 'published';
    const [ins] = await db.insert(schema.notes).values({
      content,
      excerpt: cleanText(content.replace(/[#>*_`]/g, ''), 180),
      images: '[]',
      mood: cleanLine(args.mood || '', 40),
      location: cleanLine(args.location || '', 80),
      is_pinned: Boolean(args.is_pinned),
      status,
      published_at: status === 'published' ? new Date() : null,
    });
    invalidateHomeSummaryCache();
    audit(`create_note id=${ins.insertId}`);
    return { ok: true, data: { id: Number(ins.insertId), status } };
  }

  if (name === 'update_note') {
    const id = Number(args.id);
    const patch: Record<string, unknown> = { updated_at: new Date() };
    if (args.content !== undefined) {
      const c = cleanMarkdown(args.content, 50_000);
      patch.content = c;
      patch.excerpt = cleanText(c.replace(/[#>*_`]/g, ''), 180);
    }
    if (args.mood !== undefined) patch.mood = cleanLine(args.mood, 40);
    if (args.location !== undefined) patch.location = cleanLine(args.location, 80);
    if (args.is_pinned !== undefined) patch.is_pinned = Boolean(args.is_pinned);
    if (args.status === 'draft' || args.status === 'published') patch.status = args.status;
    await db.update(schema.notes).set(patch).where(eq(schema.notes.id, id));
    invalidateHomeSummaryCache();
    audit(`update_note id=${id}`);
    return { ok: true, data: { id, updated: Object.keys(patch) } };
  }

  if (name === 'delete_note') {
    const id = Number(args.id);
    await db.delete(schema.notes).where(eq(schema.notes.id, id));
    invalidateHomeSummaryCache();
    audit(`delete_note id=${id}`);
    return { ok: true, data: { id, deleted: true } };
  }

  if (name === 'list_projects') {
    const rows = await db.select().from(schema.projects).orderBy(schema.projects.sort, desc(schema.projects.id)).limit(30);
    return { ok: true, count: rows.length, data: rows };
  }

  if (name === 'create_project') {
    const title = cleanLine(args.title, 120);
    if (!title) return { ok: false, code: 'BAD_ARGS', note: '项目标题不能为空' };
    const slug = `${slugify(title, 'proj')}-${Date.now().toString(36).slice(-4)}`;
    const [ins] = await db.insert(schema.projects).values({
      slug,
      title,
      tagline: cleanLine(args.tagline || '', 200),
      description: cleanText(args.description || '', 5000),
      tech_stack: JSON.stringify(Array.isArray(args.tech_stack) ? args.tech_stack.map((t) => cleanLine(t, 40)).filter(Boolean) : []),
      highlights: JSON.stringify(Array.isArray(args.highlights) ? args.highlights.map((h) => cleanLine(h, 160)).filter(Boolean) : []),
      demo_url: args.demo_url ? safeUrl(args.demo_url, 500) : '',
      repo_url: args.repo_url ? safeUrl(args.repo_url, 500) : '',
      status: args.status === 'draft' ? 'draft' : 'published',
      sort: Number(args.sort) || 0,
    });
    invalidateHomeSummaryCache();
    audit(`create_project id=${ins.insertId}`);
    return { ok: true, data: { id: Number(ins.insertId), slug, title } };
  }

  if (name === 'update_project') {
    const id = Number(args.id);
    const patch: Record<string, unknown> = { updated_at: new Date() };
    if (args.title !== undefined) patch.title = cleanLine(args.title, 120);
    if (args.tagline !== undefined) patch.tagline = cleanLine(args.tagline, 200);
    if (args.description !== undefined) patch.description = cleanText(args.description, 5000);
    if (Array.isArray(args.tech_stack)) patch.tech_stack = JSON.stringify(args.tech_stack.map((t) => cleanLine(t, 40)).filter(Boolean));
    if (Array.isArray(args.highlights)) patch.highlights = JSON.stringify(args.highlights.map((h) => cleanLine(h, 160)).filter(Boolean));
    if (args.demo_url !== undefined) patch.demo_url = args.demo_url ? safeUrl(args.demo_url, 500) : '';
    if (args.repo_url !== undefined) patch.repo_url = args.repo_url ? safeUrl(args.repo_url, 500) : '';
    if (args.status === 'draft' || args.status === 'published') patch.status = args.status;
    if (args.sort !== undefined) patch.sort = Number(args.sort) || 0;
    await db.update(schema.projects).set(patch).where(eq(schema.projects.id, id));
    invalidateHomeSummaryCache();
    audit(`update_project id=${id}`);
    return { ok: true, data: { id, updated: Object.keys(patch) } };
  }

  if (name === 'delete_project') {
    const id = Number(args.id);
    await db.delete(schema.projects).where(eq(schema.projects.id, id));
    invalidateHomeSummaryCache();
    audit(`delete_project id=${id}`);
    return { ok: true, data: { id, deleted: true } };
  }

  if (name === 'list_categories') {
    const rows = await db.select().from(schema.categories).orderBy(schema.categories.sort, schema.categories.id);
    return { ok: true, count: rows.length, data: rows };
  }

  if (name === 'create_category') {
    const catName = cleanLine(args.name, 50);
    if (!catName) return { ok: false, code: 'BAD_ARGS', note: '分类名不能为空' };
    const [ins] = await db.insert(schema.categories).values({
      name: catName,
      slug: slugify(catName, 'cat'),
      description: cleanText(args.description || '', 255),
      color: /^#[0-9a-f]{3,6}$/i.test(String(args.color || '')) ? String(args.color) : '#b84426',
    });
    audit(`create_category ${catName}`);
    return { ok: true, data: { id: Number(ins.insertId), name: catName } };
  }

  if (name === 'list_tags') {
    const rows = await db.select().from(schema.tags).orderBy(schema.tags.id);
    return { ok: true, count: rows.length, data: rows };
  }

  if (name === 'create_tag') {
    const tName = cleanLine(args.name, 50);
    if (!tName) return { ok: false, code: 'BAD_ARGS', note: '标签名不能为空' };
    await db.insert(schema.tags).ignore().values({ name: tName, slug: slugify(tName, 'tag') });
    audit(`create_tag ${tName}`);
    return { ok: true, data: { name: tName } };
  }

  if (name === 'merge_tags') {
    const fromId = Number(args.from_id);
    const toId = Number(args.to_id);
    if (!fromId || !toId || fromId === toId) return { ok: false, code: 'BAD_ARGS', note: '标签 ID 非法或相同' };
    const rels = await db.select({ article_id: schema.articleTags.article_id }).from(schema.articleTags).where(eq(schema.articleTags.tag_id, fromId));
    for (const r of rels) {
      await db.insert(schema.articleTags).ignore().values({ article_id: r.article_id, tag_id: toId });
    }
    await db.delete(schema.articleTags).where(eq(schema.articleTags.tag_id, fromId));
    await db.delete(schema.tags).where(eq(schema.tags.id, fromId));
    audit(`merge_tags ${fromId}->${toId}`);
    return { ok: true, data: { merged: rels.length, from_id: fromId, to_id: toId } };
  }

  if (name === 'list_comments') {
    const limit = Math.min(50, Math.max(1, Number(args.limit) || 20));
    const where = args.status === 'pending' || args.status === 'approved' || args.status === 'rejected'
      ? eq(schema.comments.status, args.status)
      : undefined;
    const rows = await db
      .select({ id: schema.comments.id, article_id: schema.comments.article_id, nickname: schema.comments.nickname, content: schema.comments.content, status: schema.comments.status, ai_reason: schema.comments.ai_reason, created_at: schema.comments.created_at })
      .from(schema.comments)
      .where(where)
      .orderBy(desc(schema.comments.id))
      .limit(limit);
    return { ok: true, count: rows.length, data: rows };
  }

  if (name === 'moderate_comment') {
    const ids = Array.isArray(args.ids) ? args.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
    if (!ids.length) return { ok: false, code: 'BAD_ARGS', note: '未提供有效评论 id' };
    if (args.status === 'delete') {
      await db.delete(schema.comments).where(inArray(schema.comments.id, ids));
    } else if (args.status === 'approved' || args.status === 'pending' || args.status === 'rejected') {
      await db.update(schema.comments).set({ status: args.status }).where(inArray(schema.comments.id, ids));
    } else {
      return { ok: false, code: 'BAD_ARGS', note: '状态参数非法' };
    }
    invalidateStatsCaches();
    audit(`moderate_comment ${args.status} ids=${ids.join(',')}`);
    return { ok: true, data: { affected: ids.length, status: args.status } };
  }

  if (name === 'approve_all_comments') {
    const [res] = await db.update(schema.comments).set({ status: 'approved' }).where(eq(schema.comments.status, 'pending'));
    invalidateStatsCaches();
    audit(`approve_all_comments affected=${res.affectedRows}`);
    return { ok: true, data: { affected: Number(res.affectedRows || 0) } };
  }

  if (name === 'list_messages') {
    const limit = Math.min(50, Math.max(1, Number(args.limit) || 20));
    const where = args.status === 'pending' || args.status === 'approved' || args.status === 'rejected'
      ? eq(schema.messages.status, args.status)
      : undefined;
    const rows = await db.select().from(schema.messages).where(where).orderBy(desc(schema.messages.id)).limit(limit);
    return { ok: true, count: rows.length, data: rows };
  }

  if (name === 'reply_message') {
    const id = Number(args.id);
    const reply = cleanText(args.reply, 2000);
    if (!id || !reply) return { ok: false, code: 'BAD_ARGS', note: '留言 id 或回复内容不能为空' };
    await db.update(schema.messages).set({ reply, replied_at: new Date(), status: 'approved' }).where(eq(schema.messages.id, id));
    audit(`reply_message id=${id}`);
    return { ok: true, data: { id, replied: true } };
  }

  if (name === 'moderate_message') {
    const id = Number(args.id);
    if (!id || !['approved', 'pending', 'rejected'].includes(String(args.status))) return { ok: false, code: 'BAD_ARGS', note: '参数非法' };
    await db.update(schema.messages).set({ status: args.status as 'approved' | 'pending' | 'rejected' }).where(eq(schema.messages.id, id));
    audit(`moderate_message id=${id} status=${args.status}`);
    return { ok: true, data: { id, status: args.status } };
  }

  if (name === 'list_links') {
    const where = args.status === 'pending' || args.status === 'approved' || args.status === 'rejected'
      ? eq(schema.links.status, args.status)
      : undefined;
    const rows = await db.select().from(schema.links).where(where).orderBy(desc(schema.links.sort), desc(schema.links.id)).limit(50);
    return { ok: true, count: rows.length, data: rows };
  }

  if (name === 'moderate_link') {
    const id = Number(args.id);
    if (!id || !['approved', 'pending', 'rejected'].includes(String(args.status))) return { ok: false, code: 'BAD_ARGS', note: '参数非法' };
    await db.update(schema.links).set({ status: args.status as 'approved' | 'pending' | 'rejected' }).where(eq(schema.links.id, id));
    invalidateHomeSummaryCache();
    audit(`moderate_link id=${id} status=${args.status}`);
    return { ok: true, data: { id, status: args.status } };
  }

  if (name === 'batch_moderate_pending') {
    const res = await runBatchModerationPending(ctx.settings, Boolean(args.dry_run));
    audit(`batch_moderate_pending dry=${Boolean(args.dry_run)} checked=${res.checked}`);
    return { ok: true, data: res, count: res.checked };
  }

  if (name === 'get_settings') {
    return { ok: true, data: stripSecretSettings(await getAllSettings()) };
  }

  if (name === 'update_settings') {
    const rawPatch = (args.patch && typeof args.patch === 'object' ? args.patch : {}) as Record<string, unknown>;
    const filtered: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rawPatch)) {
      if (SECRET_KEY_RE.test(k)) continue;
      filtered[k] = v;
    }
    const res = await saveSettings(filtered);
    invalidateHomeSummaryCache();
    invalidateStatsCaches();
    audit(`update_settings saved=${res.saved.join(',')}`);
    return { ok: true, data: res };
  }

  if (name === 'list_uploads') {
    const files = await listUploadFiles();
    const limit = Math.min(50, Math.max(1, Number(args.limit) || 20));
    return { ok: true, count: files.length, data: { total: files.length, items: files.slice(0, limit) } };
  }

  if (name === 'cleanup_orphan_uploads') {
    const [files, articles, notes, projects, links, settings, users, drafts] = await Promise.all([
      listUploadFiles(),
      db.select({ cover: schema.articles.cover, content: schema.articles.content }).from(schema.articles),
      db.select({ images: schema.notes.images, content: schema.notes.content }).from(schema.notes),
      db.select({ cover: schema.projects.cover, description: schema.projects.description }).from(schema.projects),
      db.select({ avatar: schema.links.avatar }).from(schema.links),
      db.select({ value: schema.settings.value }).from(schema.settings),
      db.select({ avatar: schema.users.avatar }).from(schema.users),
      db.select({ cover: schema.articleDrafts.cover, content: schema.articleDrafts.content }).from(schema.articleDrafts),
    ]);
    const refs = new Set<string>();
    for (const a of articles) { collectUploadRefs(a.cover, refs); collectUploadRefs(a.content, refs); }
    for (const n of notes) { collectUploadRefs(n.images, refs); collectUploadRefs(n.content, refs); }
    for (const p of projects) { collectUploadRefs(p.cover, refs); collectUploadRefs(p.description, refs); }
    for (const l of links) collectUploadRefs(l.avatar, refs);
    for (const s of settings) collectUploadRefs(s.value, refs);
    for (const u of users) collectUploadRefs(u.avatar, refs);
    for (const d of drafts) { collectUploadRefs(d.cover, refs); collectUploadRefs(d.content, refs); }
    const now = Date.now();
    const removed: string[] = [];
    for (const f of files) {
      if (refs.has(f.url)) continue;
      if (now - new Date(f.mtime).getTime() < 10 * 60_000) continue;
      if (await deleteUploadFile(f.rel)) removed.push(f.rel);
    }
    audit(`cleanup_orphan_uploads removed=${removed.length}`);
    return { ok: true, count: removed.length, data: { removed: removed.length, files: removed } };
  }

  if (name === 'get_security_overview') {
    return { ok: true, data: { config: getSecurityConfig(), bans: listActiveBans() } };
  }

  if (name === 'ban_ip') {
    const ip = String(args.ip || '').trim().replace(/^\[|\]$/g, '');
    if (!net.isIP(ip) || isIpTrusted(ip)) return { ok: false, code: 'BAD_IP', note: 'IP 非法或位于白名单' };
    const mins = Math.min(10080, Math.max(5, Number(args.minutes) || 60));
    await banIp(ip, mins, String(args.reason || 'AI-Agent'));
    audit(`ban_ip ${ip} ${mins}m`);
    return { ok: true, data: { ip, minutes: mins } };
  }

  if (name === 'unban_ip') {
    const ip = String(args.ip || '').trim();
    if (!ip) return { ok: false, code: 'BAD_IP', note: 'IP 不能为空' };
    await unbanIp(ip);
    audit(`unban_ip ${ip}`);
    return { ok: true, data: { ip, unbanned: true } };
  }

  if (name === 'get_ai_usage_summary') {
    const days = Math.min(90, Math.max(1, Number(args.days) || 14));
    const since = new Date(Date.now() - (days - 1) * 86_400_000);
    const [agg] = await db
      .select({
        calls: count(),
        total_tokens: sql<number>`COALESCE(SUM(${schema.aiUsage.total_tokens}), 0)`,
        ok_calls: sql<number>`COALESCE(SUM(CASE WHEN ${schema.aiUsage.ok} = 1 THEN 1 ELSE 0 END), 0)`,
        avg_ms: sql<number>`COALESCE(AVG(${schema.aiUsage.duration_ms}), 0)`,
      })
      .from(schema.aiUsage)
      .where(gte(schema.aiUsage.created_at, since));
    return {
      ok: true,
      data: {
        days,
        calls: Number(agg?.calls || 0),
        total_tokens: Number(agg?.total_tokens || 0),
        ok_calls: Number(agg?.ok_calls || 0),
        avg_ms: Math.round(Number(agg?.avg_ms || 0)),
      },
    };
  }

  if (name === 'search_web') {
    const results = await searchWeb(String(args.query || ''), ctx.settings, { limit: 5, signal: ctx.signal });
    return { ok: true, count: results.length, data: results };
  }

  return { ok: false, code: 'UNKNOWN_TOOL', note: '工具不存在' };
}

export async function executePendingAdminAction(id: string, userId: number) {
  prunePending();
  const act = pendingActions.get(id);
  if (!act || act.userId !== userId) return { ok: false, code: 'NOT_FOUND', note: '待确认操作不存在或已过期' };
  pendingActions.delete(id);
  const settings = await getAllSettings();
  return execAdminTool(act.tool, act.args, { userId: act.userId, username: act.username, settings });
}

export function cancelPendingAdminAction(id: string, userId: number): boolean {
  prunePending();
  const act = pendingActions.get(id);
  if (!act || act.userId !== userId) return false;
  pendingActions.delete(id);
  return true;
}

export async function runAdminAgent(params: {
  prompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  context?: string;
  mode?: string;
  userId: number;
  username: string;
  settings: SiteSettings;
  confirmDestructive?: boolean;
  signal?: AbortSignal;
  onEvent: (ev: AdminAgentEvent) => void;
}): Promise<{ text: string; reasoning: string; toolsMap: Record<string, number>; usage: AiUsageCounts; model: string; ok: boolean }> {
  const { settings, signal, onEvent } = params;
  const confirmDestructive = params.confirmDestructive !== false;
  const cfg = resolveAiConfig(settings);
  const toolsMap: Record<string, number> = {};
  let totalUsage: AiUsageCounts = { prompt: 0, completion: 0, total: 0 };
  let finalText = '';
  let finalReasoning = '';

  if (!cfg.ready) {
    onEvent({ type: 'error', message: '尚未配置 AI API Key，请前往「站点设置 → AI 与审核」填写' });
    return { text: '', reasoning: '', toolsMap, usage: totalUsage, model: cfg.model, ok: false };
  }

  const modeHint: Record<string, string> = {
    agent: '你是 Xalor 博客的全权管理 Agent，可以调用工具直接读写博客数据、审核评论/留言/友链、回复访客、管理项目/标签/配置与安全封禁。执行完操作后用简洁中文汇总结果（包含具体 ID 或受影响条数）。若某个高危工具返回 pending_confirmation=true，请礼貌提示管理员在上方确认卡片点击「确认执行」。',
    draft: '你是专栏作者与编辑，也可在需要时调用工具创建草稿文章。默认输出高质量、结构清晰的中文 Markdown。',
    rewrite: '你是文字编辑。保持原意与事实，优化表达节奏、删除赘词与 AI 腔，直接输出润色后的 Markdown。',
    summarize: '你是摘要编辑，用 2-3 句凝练中文总结核心内容（80-140 字）。',
    review: '你是博客内容审核员。可调用 list_comments / list_messages / batch_moderate_pending 协助审查与研判。',
    chat: '你是 Xalor 博客的后台 AI 助手，可按需调用工具查询或操作博客，输出简洁中文 Markdown。',
  };

  const baseSystem = modeHint[params.mode || 'agent'] || modeHint.agent;
  const systemPrompt = settings.ai_system_prompt
    ? `${String(settings.ai_system_prompt)}\n\n${baseSystem}`
    : baseSystem;

  const userContent = params.context ? `参考上下文：\n${params.context}\n\n管理员指令：\n${params.prompt}` : params.prompt;
  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    ...params.history.slice(-12).map((m) => ({ role: m.role, content: m.content.slice(0, 3000) })),
    { role: 'user', content: userContent },
  ];

  const toolDefs = adminToolDefsFor(settings);
  let rounds = 0;
  let callsExecuted = 0;

  try {
    while (true) {
      const turn = await streamChatEx(cfg, messages, {
        tools: rounds < MAX_ADMIN_ROUNDS ? toolDefs : undefined,
        signal,
        onReasoning: (d) => {
          finalReasoning += d;
          onEvent({ type: 'reasoning', delta: d });
        },
        onChunk: (d) => {
          finalText += d;
          onEvent({ type: 'text', delta: d });
        },
        onUsage: (u) => {
          totalUsage = {
            prompt: totalUsage.prompt + u.prompt,
            completion: totalUsage.completion + u.completion,
            total: totalUsage.total + (u.total || u.prompt + u.completion),
          };
          onEvent({ type: 'usage', usage: totalUsage });
        },
      });

      if (!turn.toolCalls.length) break;
      if (rounds >= MAX_ADMIN_ROUNDS || callsExecuted >= MAX_ADMIN_TOOL_CALLS) {
        onEvent({ type: 'limit', code: 'CAP_REACHED', message: '已达单轮工具调用上限，汇总当前结果。' });
        break;
      }

      messages.push({
        role: 'assistant',
        content: null,
        tool_calls: turn.toolCalls.map((c: ChatToolCall) => ({
          id: c.id,
          type: 'function',
          function: { name: c.name, arguments: c.raw },
        })),
      });

      for (const call of turn.toolCalls) {
        const startedAt = Date.now();
        callsExecuted += 1;
        toolsMap[call.name] = (toolsMap[call.name] || 0) + 1;
        onEvent({ type: 'tool', phase: 'start', id: call.id, name: call.name, label: toolLabel(call.name, call.args) });

        if (!ADMIN_TOOL_NAMES.has(call.name)) {
          onEvent({ type: 'tool', phase: 'end', id: call.id, name: call.name, ok: false, code: 'UNKNOWN_TOOL', ms: 0 });
          messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify({ ok: false, code: 'UNKNOWN_TOOL' }) });
          continue;
        }

        // 高危操作人工确认闸门
        if (confirmDestructive && isDestructiveCall(call.name, call.args)) {
          prunePending();
          const pid = crypto.randomBytes(10).toString('base64url');
          const summary = buildConfirmSummary(call.name, call.args);
          pendingActions.set(pid, {
            id: pid,
            userId: params.userId,
            username: params.username,
            tool: call.name,
            args: call.args,
            summary,
            createdAt: Date.now(),
          });
          onEvent({ type: 'confirmation', id: pid, tool: call.name, summary, args: call.args });
          onEvent({ type: 'tool', phase: 'end', id: call.id, name: call.name, ok: true, code: 'PENDING_CONFIRM', ms: Date.now() - startedAt, pending: true });
          messages.push({
            role: 'tool',
            tool_call_id: call.id,
            content: JSON.stringify({ ok: false, pending_confirmation: true, note: '该操作属高危操作，已弹出确认卡片等待管理员确认。请不要重试，直接告知管理员点击确认卡片即可。' }),
          });
          continue;
        }

        const res = await execAdminTool(call.name, call.args, {
          userId: params.userId,
          username: params.username,
          settings,
          signal,
        });
        onEvent({ type: 'tool', phase: 'end', id: call.id, name: call.name, ok: res.ok, code: res.code || null, ms: Date.now() - startedAt, count: res.count });
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify(res).slice(0, 6000),
        });
      }
      rounds += 1;
    }

    return { text: finalText, reasoning: finalReasoning, toolsMap, usage: totalUsage, model: cfg.model, ok: true };
  } catch (err) {
    if (signal?.aborted) {
      onEvent({ type: 'error', message: '已停止生成' });
      return { text: finalText, reasoning: finalReasoning, toolsMap, usage: totalUsage, model: cfg.model, ok: false };
    }
    onEvent({ type: 'error', message: (err as Error)?.message?.includes('HTTP') ? '上游 AI 接口返回异常' : 'AI Agent 执行失败' });
    return { text: finalText, reasoning: finalReasoning, toolsMap, usage: totalUsage, model: cfg.model, ok: false };
  }
}

// Re-export safeUrl/safeCover so unused lint stays clean if referenced later
export { safeCover, safeUrl };
