/**
 * 统一 AI 服务层（OpenAI 兼容 Client + Tool Calls/Reasoning 流式协议 + 用量计量）
 */
import { env } from '../env.js';
import { getDb, schema } from '../db/client.js';
import { logger } from '../logger.js';
import { assertPublicUrl, isUsableHttpsBase } from './netGuard.js';
import type { SiteSettings } from './settings.js';

export {
  localModeration,
  localModerationScore,
  moderateContent,
  normalizeForSpam,
  PENDING_SCORE,
  REJECT_SCORE,
  type LocalModerationResult,
  type ModerateOptions,
  type ModerationVerdict,
} from './aiModeration.js';
export { resolveWebSearchReady } from './webSearch.js';

export interface ResolvedAiConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  temperature: number;
  maxTokens: number;
  reasoningEffort: string;
  ready: boolean;
}

export interface ChatToolCall {
  id: string;
  name: string;
  raw: string;
  args: Record<string, unknown>;
}

export type ChatMessage =
  | { role: 'system' | 'user' | 'assistant'; content: string | null; tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }> }
  | { role: 'tool'; tool_call_id: string; content: string };

export interface ToolDef {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface AiUsageCounts {
  prompt: number;
  completion: number;
  total: number;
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
  messages: ChatMessage[],
  stream = false,
  tools?: ToolDef[],
) {
  return {
    model: cfg.model,
    messages,
    temperature: cfg.temperature,
    max_tokens: cfg.maxTokens,
    stream,
    ...(cfg.reasoningEffort ? { reasoning_effort: cfg.reasoningEffort } : {}),
    ...(tools?.length ? { tools, tool_choice: 'auto' } : {}),
    ...(stream ? { stream_options: { include_usage: true } } : {}),
  };
}

export async function chatOnce(
  cfg: ResolvedAiConfig,
  messages: ChatMessage[],
  timeoutMs = 30_000,
): Promise<{ text: string; usage: AiUsageCounts }> {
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

export async function streamChatEx(
  cfg: ResolvedAiConfig,
  messages: ChatMessage[],
  opts: {
    tools?: ToolDef[];
    signal?: AbortSignal;
    onChunk?: (text: string) => void;
    onReasoning?: (text: string) => void;
    onUsage?: (u: AiUsageCounts) => void;
  },
): Promise<{ text: string; reasoning: string; toolCalls: ChatToolCall[]; usage: AiUsageCounts }> {
  if (!cfg.ready) {
    const err = new Error('AI 未配置或地址不安全') as Error & { code?: string };
    err.code = 'AI_NOT_CONFIGURED';
    throw err;
  }
  await assertPublicUrl(cfg.baseUrl);
  const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify(buildChatPayload(cfg, messages, true, opts.tools)),
    redirect: 'error',
    signal: opts.signal,
  });
  if (!res.ok || !res.body) throw new Error(`AI HTTP ${res.status}`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let fullText = '';
  let fullReasoning = '';
  let usage: AiUsageCounts = { prompt: 0, completion: 0, total: 0 };
  const toolAcc = new Map<number, { id: string; name: string; raw: string }>();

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
      if (data === '[DONE]') break;
      try {
        const parsed = JSON.parse(data) as {
          choices?: Array<{
            delta?: {
              content?: string | null;
              reasoning_content?: string | null;
              reasoning?: string | null;
              tool_calls?: Array<{
                index?: number;
                id?: string;
                function?: { name?: string; arguments?: string };
              }>;
            };
          }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
        };
        const delta = parsed.choices?.[0]?.delta;
        if (delta) {
          const reasonDelta = delta.reasoning_content ?? delta.reasoning;
          if (reasonDelta) {
            fullReasoning += reasonDelta;
            opts.onReasoning?.(reasonDelta);
          }
          if (delta.content) {
            fullText += delta.content;
            opts.onChunk?.(delta.content);
          }
          if (Array.isArray(delta.tool_calls)) {
            for (const tc of delta.tool_calls) {
              const idx = Number.isInteger(tc.index) ? Number(tc.index) : 0;
              const cur = toolAcc.get(idx) || { id: '', name: '', raw: '' };
              if (tc.id) cur.id = tc.id;
              if (tc.function?.name) cur.name += tc.function.name;
              if (tc.function?.arguments) cur.raw += tc.function.arguments;
              toolAcc.set(idx, cur);
            }
          }
        }
        if (parsed.usage) {
          usage = {
            prompt: Number(parsed.usage.prompt_tokens || 0),
            completion: Number(parsed.usage.completion_tokens || 0),
            total: Number(parsed.usage.total_tokens || 0),
          };
          opts.onUsage?.(usage);
        }
      } catch {
        continue;
      }
    }
  }

  const toolCalls: ChatToolCall[] = [...toolAcc.entries()]
    .sort(([a], [b]) => a - b)
    .map(([idx, entry]) => {
      let args: Record<string, unknown> = {};
      try {
        const parsed = entry.raw ? JSON.parse(entry.raw) : {};
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          args = parsed as Record<string, unknown>;
        }
      } catch {
        args = {};
      }
      return {
        id: entry.id || `tc_${idx}`,
        name: entry.name.trim(),
        raw: entry.raw || '{}',
        args,
      };
    });

  return { text: fullText, reasoning: fullReasoning, toolCalls, usage };
}

export async function streamChat(
  cfg: ResolvedAiConfig,
  messages: ChatMessage[],
  opts: {
    signal?: AbortSignal;
    onChunk: (text: string) => void;
    onUsage?: (u: AiUsageCounts) => void;
  },
): Promise<void> {
  await streamChatEx(cfg, messages, opts);
}

export async function recordAiUsage(entry: {
  kind: 'admin' | 'visitor';
  sessionId?: number | null;
  model?: string;
  usage: AiUsageCounts;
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

export function resolveImageSearchConfigured(settings: SiteSettings): boolean {
  const provider = String(settings.imagesearch_provider || env.imageSearch.provider || 'auto');
  if (provider === 'auto' || provider === 'openverse' || provider === 'wikimedia') return true;
  return Boolean(String(settings.imagesearch_api_key || env.imageSearch.apiKey || '').trim());
}
