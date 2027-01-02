/**
 * 统一 AI 服务层（OpenAI 兼容 Client + 本地规则审核 + LLM 深度复核 + 用量计量）
 */
import { env } from '../env.js';
import { getDb, schema } from '../db/client.js';
import { logger } from '../logger.js';
import { assertPublicUrl, isUsableHttpsBase } from './netGuard.js';
import type { SiteSettings } from './settings.js';

export interface ResolvedAiConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  temperature: number;
  maxTokens: number;
  reasoningEffort: string;
  ready: boolean;
}

export function resolveAiConfig(settings: SiteSettings = {}): ResolvedAiConfig {
  const baseUrl = String(settings.ai_base_url || env.ai.baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  const model = String(settings.ai_model || env.ai.model || 'gpt-5-mini').trim();
  const apiKey = String(settings.ai_api_key || env.ai.apiKey || '').trim();
  const tempRaw = Number(settings.ai_temperature);
  const maxRaw = Number(settings.ai_max_tokens);
  const temperature = Number.isFinite(tempRaw) && tempRaw >= 0 && tempRaw <= 2 ? tempRaw : env.ai.temperature;
  const maxTokens = Number.isFinite(maxRaw) && maxRaw >= 256 && maxRaw <= 32768 ? Math.round(maxRaw) : env.ai.maxTokens;
  const effort = String(settings.ai_reasoning_effort || env.ai.reasoningEffort || '').trim().toLowerCase();
  const reasoningEffort = ['low', 'medium', 'high'].includes(effort) ? effort : '';
  const ready = Boolean(apiKey && model && isUsableHttpsBase(baseUrl));
  return { baseUrl, model, apiKey, temperature, maxTokens, reasoningEffort, ready };
}

export function buildChatPayload(
  cfg: ResolvedAiConfig,
  messages: Array<{ role: string; content: string }>,
  stream = false,
) {
  return {
    model: cfg.model,
    messages,
    temperature: cfg.temperature,
    max_tokens: cfg.maxTokens,
    stream,
    ...(cfg.reasoningEffort ? { reasoning_effort: cfg.reasoningEffort } : {}),
    ...(stream ? { stream_options: { include_usage: true } } : {}),
  };
}

export async function chatOnce(
  cfg: ResolvedAiConfig,
  messages: Array<{ role: string; content: string }>,
  timeoutMs = 30_000,
): Promise<{ text: string; usage: { prompt: number; completion: number; total: number } }> {
  if (!cfg.ready) throw new Error('AI 未配置或地址不安全');
  await assertPublicUrl(cfg.baseUrl);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify(buildChatPayload(cfg, messages, false)),
      redirect: 'error',
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`AI HTTP ${res.status}`);
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    return {
      text: String(json.choices?.[0]?.message?.content || '').trim(),
      usage: {
        prompt: Number(json.usage?.prompt_tokens || 0),
        completion: Number(json.usage?.completion_tokens || 0),
        total: Number(json.usage?.total_tokens || 0),
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function streamChat(
  cfg: ResolvedAiConfig,
  messages: Array<{ role: string; content: string }>,
  opts: {
    signal?: AbortSignal;
    onChunk: (text: string) => void;
    onUsage?: (u: { prompt: number; completion: number; total: number }) => void;
  },
): Promise<void> {
  if (!cfg.ready) throw new Error('AI 未配置或地址不安全');
  await assertPublicUrl(cfg.baseUrl);
  const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify(buildChatPayload(cfg, messages, true)),
    redirect: 'error',
    signal: opts.signal,
  });
  if (!res.ok || !res.body) throw new Error(`AI HTTP ${res.status}`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const data = trimmed.slice(5).trim();
      if (data === '[DONE]') return;
      try {
        const parsed = JSON.parse(data) as {
          choices?: Array<{ delta?: { content?: string } }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
        };
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) opts.onChunk(delta);
        if (parsed.usage && opts.onUsage) {
          opts.onUsage({
            prompt: Number(parsed.usage.prompt_tokens || 0),
            completion: Number(parsed.usage.completion_tokens || 0),
            total: Number(parsed.usage.total_tokens || 0),
          });
        }
      } catch {
        continue;
      }
    }
  }
}

export interface ModerationVerdict {
  action: 'approved' | 'pending' | 'rejected';
  score: number;
  reason: string;
}

const AMBIGUOUS_SPAM_TERMS = ['兼职', '刷单', '返利', '代购', '信用卡', '中奖', '免费领', '稳赚', '日赚', '代理加盟'];
const ABUSE_TERMS = ['傻逼', '操你妈', '草泥马', '滚蛋', '去死', '脑残'];

export function localModerationScore(content: string, nickname = '', website = ''): ModerationVerdict {
  let score = 0;
  const reasons: string[] = [];
  const lower = `${content} ${nickname} ${website}`.toLowerCase();

  for (const t of AMBIGUOUS_SPAM_TERMS) {
    if (lower.includes(t)) {
      score += 35;
      reasons.push(`可疑推广词:${t}`);
      break;
    }
  }
  for (const t of ABUSE_TERMS) {
    if (lower.includes(t)) {
      score += 45;
      reasons.push('不友善用语');
      break;
    }
  }
  const urlCount = (content.match(/https?:\/\/|www\./gi) || []).length;
  if (urlCount >= 2) {
    score += 30;
    reasons.push(`多外链(${urlCount})`);
  } else if (urlCount === 1) {
    score += 10;
  }
  if (/(.)\1{9,}/.test(content)) {
    score += 35;
    reasons.push('重复字符刷屏');
  }
  if (score >= env.ai.rejectScore) return { action: 'rejected', score, reason: reasons.join(';') || '高风险内容' };
  if (score >= env.ai.pendingScore) return { action: 'pending', score, reason: reasons.join(';') || '疑似需人工复核' };
  return { action: 'approved', score, reason: '' };
}

export async function moderateContent(
  content: string,
  nickname: string,
  website: string,
  settings: SiteSettings,
  opts: { failClosed?: boolean } = {},
): Promise<ModerationVerdict> {
  if (!settings.ai_moderation) {
    return opts.failClosed
      ? { action: 'pending', score: 0, reason: '等待人工审核' }
      : { action: 'approved', score: 0, reason: '' };
  }
  const local = localModerationScore(content, nickname, website);
  if (local.action === 'rejected') return local;

  const cfg = resolveAiConfig(settings);
  const shouldCallLlm = Boolean(settings.ai_llm_moderation && cfg.ready && (local.action === 'pending' || opts.failClosed));
  if (!shouldCallLlm) return local;

  try {
    const res = await chatOnce(
      cfg,
      [
        {
          role: 'system',
          content:
            '你是个人博客内容审核助手。只返回 JSON：{"action":"approved|pending|rejected","reason":"简短中文原因"}。垃圾广告/恶意辱骂判 rejected，拿不准判 pending，正常讨论判 approved。',
        },
        { role: 'user', content: content.slice(0, 1200) },
      ],
      10_000,
    );
    const jsonMatch = res.text.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]) as { action?: string; reason?: string };
      if (parsed.action === 'approved' || parsed.action === 'pending' || parsed.action === 'rejected') {
        return {
          action: parsed.action,
          score: local.score,
          reason: String(parsed.reason || local.reason || '').slice(0, 120),
        };
      }
    }
  } catch (err) {
    logger.warn({ err }, 'LLM moderation fallback to local verdict');
  }
  return local.action === 'approved' && opts.failClosed
    ? { action: 'pending', score: local.score, reason: 'AI 复核暂不可用' }
    : local;
}

export async function recordAiUsage(entry: {
  kind: 'admin' | 'visitor';
  sessionId?: number | null;
  model?: string;
  usage: { prompt: number; completion: number; total: number };
  tools?: Record<string, number>;
  durationMs: number;
  ok: boolean;
  errorCode?: string;
}): Promise<void> {
  try {
    const toolCount = Object.values(entry.tools || {}).reduce((a, b) => a + b, 0);
    await getDb().insert(schema.aiUsage).values({
      kind: entry.kind,
      session_id: entry.sessionId ?? null,
      model: String(entry.model || '').slice(0, 80),
      prompt_tokens: entry.usage.prompt,
      completion_tokens: entry.usage.completion,
      total_tokens: entry.usage.total || entry.usage.prompt + entry.usage.completion,
      tool_calls: toolCount,
      tools: JSON.stringify(entry.tools || {}),
      duration_ms: Math.max(0, Math.round(entry.durationMs)),
      ok: entry.ok,
      error_code: String(entry.errorCode || '').slice(0, 40),
    });
  } catch (err) {
    logger.warn({ err }, 'Failed to record AI usage');
  }
}

export function resolveWebSearchReady(settings: SiteSettings): boolean {
  if (!settings.websearch_enabled) return false;
  const provider = String(settings.websearch_provider || env.webSearch.provider || 'tavily');
  if (provider === 'searxng') {
    return isUsableHttpsBase(String(settings.websearch_base_url || env.webSearch.baseUrl || ''));
  }
  return Boolean(String(settings.websearch_api_key || env.webSearch.apiKey || '').trim());
}

export function resolveImageSearchConfigured(settings: SiteSettings): boolean {
  const provider = String(settings.imagesearch_provider || env.imageSearch.provider || 'auto');
  if (provider === 'auto' || provider === 'openverse' || provider === 'wikimedia') return true;
  return Boolean(String(settings.imagesearch_api_key || env.imageSearch.apiKey || '').trim());
}
