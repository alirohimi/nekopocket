// ============================================================================
// OmniFlow — AI categorization engine (hybrid tier, port of the iOS AIManager).
//
//   Tier 1: Dictionary / regex — always available, $0, offline.
//   Tier 2: BYOK LLM (OpenAI, Anthropic, or Gemini) — only called if the
//           user stored a key in the vault. The request is a small,
//           well-scoped prompt; the key never leaves the browser.
//
// The LLM returns { category, merchant?, confidence }; on any failure we
// fall back to the dictionary result and tag the tier so the UI can show
// which engine produced the category.
// ============================================================================

import type { AITier, Category, LLMProvider, ThinkingLevel } from '../domain/types';

export interface CategorizeInput {
  merchant: string;
  description?: string;
  amount?: number;
  currency?: string;
}

export interface CategorizeResult {
  category: string;
  merchant: string;
  confidence: number; // 0..1
  tier: AITier;
  matchedOn?: string;
}

// ---------------------------------------------------------------------------
// Dictionary / regex tier
// ---------------------------------------------------------------------------

interface Rule {
  test: RegExp;
  category: string;
}

const RULES: Rule[] = [
  { test: /\b(7-?eleven|subway|kfc|mcdonald|burger|pizza|starbucks|luckin|coffee|cafe|restaurant|foodpanda|grabfood|gofood|deliveroo|domino|halal|laksa|bakkt|nyonya|char kuey|papadom|nasi|roti|kopi|teh)\b/i, category: 'Food & Dining' },
  { test: /\b(groceries|lotus|carrefour|aesop|jmart|giant|mydin|shopee mart|grabmart|99|cemega|krisflyer|grocery|fresh|supermarket)\b/i, category: 'Groceries' },
  { test: /\b(grab|gojek|taxi|uber|transit|mrt|lrt|monorail|rapid|flyer|flyt|bus|bike|tokoc|petronas|shell|caltex|fuel|petrol|oil|highway|toll)\b/i, category: 'Transport' },
  { test: /\b(rent|deposit|property|management|strata|condo|condominium|landlord|slam|tln|tenaga|air|water|electric|samsung|telekom|celcom|maxis|digi|tm|unifi|yes|wifi|broadband|internet|bill|utility)\b/i, category: 'Utilities' },
  { test: /\b(school|university|tutor|course|class| tuition|coursera|edward|learn|education|book|textbook)\b/i, category: 'Education' },
  { test: /\b(clinic|hospital|pharm|chemist|guardian|watson|eye|dental|gym|fitness|wellness|supplement|vitamin)\b/i, category: 'Health & Beauty' },
  { test: /\b(netflix|spotify|disney|hulu|crunchyroll|steam|playstation|nintendo|iqiyi|tiktok|youtube|google|apple|subscri|premium|membership|pro)\b/i, category: 'Entertainment' },
  { test: /\b(amazon|shein|aliexpress|lazada|shopee|taobao|ikea|uniqlo|gucci|zara|ikea|home|furniture|apple store|samsung store|electronics|philel|fashion)\b/i, category: 'Shopping' },
  { test: /\b(airasia|scoot|tiger|malindo|traveloka|klook|hotel|resort|booking|agoda|flight|ticket|visa|immigration|trav)\b/i, category: 'Travel' },
  { test: /\b(bank|transfer|savings|fund|portfolio|broker|trade|invest|dividend|reinvest|purchase|etf|shares|crypto|coin|bit|swap)\b/i, category: 'Investments' },
  { test: /\b(salary|payroll|bonus|commission|freelance|gig|income|refund|cashback)\b/i, category: 'Income' },
];

export function categorizeByDictionary(
  input: CategorizeInput,
  categories: Category[],
): CategorizeResult {
  const haystack = `${input.merchant} ${input.description ?? ''}`.toLowerCase();
  for (const rule of RULES) {
    if (rule.test.test(haystack)) {
      const cat = categories.find((c) => c.name.toLowerCase() === rule.category.toLowerCase());
      return {
        category: cat?.name ?? 'Other',
        merchant: input.merchant,
        confidence: 0.7,
        tier: 'dictionary',
        matchedOn: rule.test.source.slice(0, 60),
      };
    }
  }
  // No rule matched — return "Other".
  const other = categories.find((c) => c.name === 'Other') ?? categories[categories.length - 1];
  return {
    category: other?.name ?? 'Other',
    merchant: input.merchant,
    confidence: 0.2,
    tier: 'dictionary',
  };
}

// ---------------------------------------------------------------------------
// BYOK LLM tier
// ---------------------------------------------------------------------------

export interface LLMConfig {
  provider: LLMProvider;
  apiKey: string;
  model?: string;
  /** 'openai-compat' only: base URL of the OpenAI-compatible endpoint, e.g.
   *  https://openrouter.ai/api/v1, https://api.groq.com/openai/v1,
   *  http://localhost:11434/v1. Falls back to the OpenAI API when empty. */
  baseUrl?: string;
  /** Platform-level reasoning effort (admin-set): low | medium | high.
   *  Mapped to each provider's native thinking control where supported. */
  thinking?: ThinkingLevel;
}

/** Bounded LLM response size so a provider's own output can never stall or
 *  blow the context. Bump via `categorizeByLLM`/`parseStatement` callers
 *  that ask for a JSON array. */
export const LLM_MAX_TOKENS = {
  categorize: 256,      // single JSON object: {"category", "merchant", ...}
  statementChunk: 8192, // one extraction chunk: array of many transactions
} as const;

export async function categorizeByLLM(
  input: CategorizeInput,
  categories: Category[],
  cfg: LLMConfig,
): Promise<CategorizeResult> {
  const catNames = categories.map((c) => c.name);
  const sys = `You are a personal finance categorisation engine. Given a merchant name and optional description, pick exactly one category from this list: [${catNames.join(', ')}]. If none fit, use "Other". Reply with ONLY a JSON object: {"category":string,"merchant":string,"confidence":number(0-1),"reason":string(<=20 words)}. No other text.`;

  const user = JSON.stringify({
    merchant: input.merchant,
    description: input.description ?? '',
    amount: input.amount ?? null,
    currency: input.currency ?? null,
  });

  const raw = await callLLM(cfg, sys, user, [], true, LLM_MAX_TOKENS.categorize);
  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // The LLM returned prose; best-effort regex extraction.
    const m = raw.match(/\{[\s\S]*\}/);
    try {
      parsed = m ? JSON.parse(m[0]) : { category: 'Other', confidence: 0.1 };
    } catch {
      parsed = { category: 'Other', confidence: 0.1 };
    }
  }
  // A provider can return a bare string/number/null — guard before property access.
  if (!parsed || typeof parsed !== 'object') parsed = { category: 'Other', confidence: 0.1 };
  const valid = catNames.includes(parsed.category) ? parsed.category : 'Other';
  return {
    category: valid,
    merchant: parsed.merchant || input.merchant,
    confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.5,
    tier: 'llm-byok',
    matchedOn: parsed.reason,
  };
}

// ---------------------------------------------------------------------------
// LLM transport — one branch per provider.
// ---------------------------------------------------------------------------

// Pull a human-readable reason out of a provider's error body so the UI can
// show *why* a call failed (invalid key, quota, blocked content, ...). The
// key itself is never echoed; only the provider's message field.

// CORS-open relay in front of the adaCode gateway. The gateway sends CORS
// headers on the OPTIONS preflight but NOT on actual responses (verified: a
// 200 success carries zero access-control-allow-origin headers), so
// browsers cannot read ANY response from it — Safari surfaces the failure
// as an opaque "Load failed" and the provider's real error message never
// reaches the UI. The relay forwards the request server-side and echoes CORS
// headers on every response. The URL is resolved at runtime from
// public/adacode-relay.json (deploy-time editable, no rebuild) with fallbacks
// to VITE_ADACODE_RELAY_URL, then a hardcoded default. See adacodeRelay.ts.
import { getRelayUrl } from './adacodeRelay';
import { canonicalCompatBase, legacyCompatBase } from '../../supabase/functions/neko-ai/compat.mjs';

async function apiErrorBody(res: Response): Promise<string> {
  try {
    const t = await res.text();
    try {
      const j = JSON.parse(t);
      const m = j?.error?.message ?? j?.message;
      if (typeof m === 'string' && m) return m;
    } catch {
      /* not JSON — fall through to raw (truncated) text */
    }
    return t.slice(0, 160);
  } catch {
    return 'no response body';
  }
}

/** reasoning_effort is only accepted by OpenAI reasoning models (o1/o3/o4/
 *  gpt-5); sending it for e.g. gpt-4o is a 400 — so gate it on the model
 *  name. Other models rely on the coach's prompt-level thinking style. */
function openaiReasoningEffort(model: string, level?: ThinkingLevel): Record<string, unknown> {
  if (!level || !/(^|\/)(o[134](-|$)|gpt-5)/.test(model)) return {};
  return { reasoning_effort: level };
}

export async function callLLM(
  cfg: LLMConfig,
  sys: string,
  user: string,
  images: string[] = [],
  jsonMode = false,
  maxTokens: number = 256,
): Promise<string> {
  const imgs = images.filter(Boolean);
  if (cfg.provider === 'anthropic') {
    const model = cfg.model ?? 'claude-3-5-sonnet-latest';
    // With images the user content becomes a block list: text + image.
    const content: unknown = imgs.length === 0
      ? user
      : [
          ...imgs.map((d) => {
            const m = d.match(/^data:([^;]+);base64,(.*)$/);
            return {
              type: 'image',
              source: { type: 'base64', media_type: m?.[1] ?? 'image/jpeg', data: m?.[2] ?? d },
            };
          }),
          { type: 'text', text: user },
        ];
    // Platform thinking level → Anthropic extended thinking. max_tokens must
    // exceed the thinking budget, and temperature must be 1 (API default).
    const level = cfg.thinking ?? 'medium';
    const budget = { low: 2048, medium: 8192, high: 16384 }[level];
    const body: Record<string, unknown> = {
      model,
      max_tokens: Math.max(maxTokens, budget + 1024),
      system: sys,
      messages: [{ role: 'user', content }],
      thinking: { type: 'enabled', budget_tokens: budget },
    };
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': cfg.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`anthropic ${res.status}: ${await apiErrorBody(res)}`);
    const j = await res.json();
    // With extended thinking enabled, content[0] is the thinking block —
    // the ANSWER is the first type:'text' block (thinking off: content[0]).
    const firstText = Array.isArray(j?.content)
      ? (j.content.find((b: { type?: string }) => b?.type === 'text')?.text ?? '')
      : '';
    return firstText || (j?.content?.[0]?.text ?? '');
  }

  if (cfg.provider === 'gemini') {
    // Gemini (AI Studio) — $0 free tier. Since May 2026 AI Studio issues
    // "authorization keys" (AQ…) by default; those are ONLY accepted via
    // header auth (x-goog-api-key) — the legacy ?key=*** query form is
    // rejected with API_KEY_INVALID even for perfectly valid keys. Legacy
    // AIza… keys work either way, so we always send the header. The
    // preflight from a static origin explicitly allows this header.
    // Default model tracks the current API recommendation; override via
    // prefs.llmModel if a different model is wanted.
    const model = cfg.model?.trim() || 'gemini-3.8-flash';
    const url =
      'https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(model) + ':generateContent';
    const parts: Record<string, unknown>[] = [{ text: user }];
    for (const d of imgs) {
      const m = d.match(/^data:([^;]+);base64,(.*)$/);
      parts.push({ inline_data: { mime_type: m?.[1] ?? 'image/jpeg', data: m?.[2] ?? d } });
    }
    const body: Record<string, unknown> = {
      contents: [{ role: 'user', parts }],
      systemInstruction: { parts: [{ text: sys }] },
      generationConfig: {
        temperature: 0,
        maxOutputTokens: maxTokens,
        ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
      },
    };
    // Platform thinking level → Gemini thinkingConfig thinkingBudget. Only
    // sent for models that support thinking (2.5+/3.x) — older ones 400 on it.
    // IMPORTANT: maxOutputTokens must EXCEED the thinking budget — Gemini 2.5+
    // spends the shared output budget on thinking first, so a small cap (e.g.
    // the coach's 768) gets entirely consumed by reasoning and the visible
    // answer is cut mid-sentence. Pad the cap above the budget.
    if (cfg.thinking && /^gemini-(2\.5|[3-9])/.test(model)) {
      const budget = { low: 1024, medium: 8192, high: 24576 }[cfg.thinking];
      (body.generationConfig as Record<string, unknown>).thinkingConfig = { thinkingBudget: budget };
      (body.generationConfig as Record<string, unknown>).maxOutputTokens = Math.max(maxTokens, budget + 1024);
    }
    // The free tier sheds load with 503 "high demand" and 429 rate limits;
    // both are transient, so retry with backoff before declaring failure.
    // Bounded so a permanently-unavailable model still fails fast-ish.
    let res: Response;
    for (let attempt = 0; ; attempt++) {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey },
        body: JSON.stringify(body),
      });
      if (res.ok || !(res.status === 503 || res.status === 429) || attempt >= 2) break;
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    }
    if (!res.ok) throw new Error(`gemini ${res.status}: ${await apiErrorBody(res)}`);
    const j = await res.json();
    // A blocked/failed generation returns no candidates — surface the reason.
    const parts2 = j?.candidates?.[0]?.content?.parts;
    if (!parts2?.length && j?.candidates?.length) {
      const reason = j.candidates[0]?.finishReason ? ` (finishReason: ${j.candidates[0].finishReason})` : '';
      throw new Error(`gemini empty response${reason}`);
    }
    if (!parts2?.length) throw new Error(`gemini empty response: ${JSON.stringify(j).slice(0, 160)}`);
    return parts2[0].text ?? '';
  }

  if (cfg.provider === 'adacode' || (cfg.provider === 'openai-compat' && canonicalCompatBase(cfg.baseUrl) === legacyCompatBase)) {
    // adaCode — OpenAI-compatible gateway (Bearer key, /v1/chat/completions,
    // OpenAI-shaped request/response incl. response_format json_mode and
    // image_url blocks). The gateway sends CORS headers on the OPTIONS
    // preflight only — actual responses (200 success AND 401/403 errors)
    // carry NO access-control-allow-origin header, so browsers cannot read
    // any response from it (Safari: opaque "Load failed"). All browser
    // traffic therefore goes through the CORS-open relay (ADACODE_RELAY_URL),
    // a stateless Supabase Edge Function that forwards server-side and
    // echoes CORS on every response. The user's key still transits the relay
    // per-request (HTTPS only); it is stored nowhere.
    // Default model is claude-opus-4-6 (smartest available); override via
    // prefs.llmModel (claude-*, gpt-*, gemini-*, deepseek-*, glm-*, qwen-*, adacode-*-flash…).
    const model = cfg.model ?? 'claude-opus-4-6';
    const relayUrl = await getRelayUrl();
    const content: unknown = imgs.length === 0
      ? user
      : [
          { type: 'text', text: user },
          ...imgs.map((d) => ({ type: 'image_url', image_url: { url: d } })),
        ];
    let res: Response;
    try {
      res = await fetch(relayUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          max_tokens: maxTokens,
          ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
          messages: [
            { role: 'system', content: sys },
            { role: 'user', content },
          ],
        }),
      });
    } catch (e) {
      // With the relay, provider errors are readable (ACAO: * on every
      // response), so a fetch rejection here means the relay itself was
      // unreachable (network down, DNS, relay project paused) — not a
      // hidden provider 401/403. Surface the relay URL so the user can
      // diagnose it.
      const raw = e instanceof Error ? e.message : String(e);
      throw new Error(
        `adacode: relay unreachable ("${raw}") — the CORS-open relay at ` +
          `${relayUrl} could not be reached (Supabase project paused, CORS, ` +
          `or the function not deployed). To point the app at a working relay ` +
          `WITHOUT a rebuild, edit public/adacode-relay.json in the deployed ` +
          `site (or self-host: node tools/adacode-relay-node.cjs + tunnel). ` +
          `Provider errors (invalid key, quota) surface as normal adacode responses.`,
      );
    }
    if (!res.ok) throw new Error(`adacode ${res.status}: ${await apiErrorBody(res)}`);
    const j = await res.json();
    return j?.choices?.[0]?.message?.content ?? '';
  }

  if (cfg.provider === 'openai-compat') {
    // OpenAI-compatible custom endpoint (OpenRouter, Groq, DeepSeek, LM
    // Studio, Ollama, vLLM, …). Bearer key, /chat/completions, OpenAI-shaped
    // request/response incl. response_format json_mode and image_url blocks.
    // The base URL comes from the platform-default row (base_url); normalize
    // it so both "https://host/v1" and bare "https://host" forms work.
    const model = cfg.model?.trim() || 'gpt-4o-mini';
    const rawBase = (cfg.baseUrl ?? '').trim() || 'https://api.openai.com/v1';
    const clean = rawBase.replace(/\/+$/, '');
    const url = /\/v\d+(?:beta)?$/.test(clean)
      ? `${clean}/chat/completions`
      : `${clean}/v1/chat/completions`;
    const content: unknown = imgs.length === 0
      ? user
      : [
          { type: 'text', text: user },
          ...imgs.map((d) => ({ type: 'image_url', image_url: { url: d } })),
        ];
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: maxTokens,
        ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
        ...openaiReasoningEffort(model, cfg.thinking),
        messages: [
          { role: 'system', content: sys },
          { role: 'user', content },
        ],
      }),
    });
    if (!res.ok) throw new Error(`openai-compat ${res.status}: ${await apiErrorBody(res)}`);
    const j = await res.json();
    return j?.choices?.[0]?.message?.content ?? '';
  }

  // Default: OpenAI.
  const model = cfg.model ?? 'gpt-4o-mini';
  const content: unknown = imgs.length === 0
    ? user
    : [
        { type: 'text', text: user },
        ...imgs.map((d) => ({ type: 'image_url', image_url: { url: d } })),
      ];
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: maxTokens,
      ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
      ...openaiReasoningEffort(model, cfg.thinking),
      messages: [
        { role: 'system', content: sys },
        { role: 'user', content },
      ],
    }),
  });
  if (!res.ok) throw new Error(`openai ${res.status}: ${await apiErrorBody(res)}`);
  const j = await res.json();
  return j?.choices?.[0]?.message?.content ?? '';
}

// ---------------------------------------------------------------------------
// Tool-calling transport (coach agent loop).
//
// Normalized message/tool shapes translated per provider: OpenAI-style
// tools+tool_calls (adacode relay, openai-compat, openai), Anthropic
// input_schema + tool_use/tool_result blocks, Gemini functionDeclarations +
// functionCall/functionResponse parts. The legacy single-shot `callLLM`
// above is untouched — callers that inject a legacy transport keep the old
// path, and the coach falls back to it when a provider rejects tools.
// ---------------------------------------------------------------------------

export interface ToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ToolCallReq {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ChatMsg {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  /** Data-URL images attached to a user turn (first round only). */
  images?: string[];
  toolCalls?: ToolCallReq[];
  toolCallId?: string;
  toolName?: string;
}

export type ChatTransport = (
  cfg: LLMConfig,
  messages: ChatMsg[],
  tools?: ToolDef[],
  opts?: { maxTokens?: number },
) => Promise<{ text: string; toolCalls: ToolCallReq[] }>;

function parseToolArgs(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object') return raw as Record<string, unknown>;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>;
    } catch {
      /* fall through */
    }
  }
  return {};
}

export async function callLLMChat(
  cfg: LLMConfig,
  messages: ChatMsg[],
  tools: ToolDef[] = [],
  opts: { maxTokens?: number } = {},
): Promise<{ text: string; toolCalls: ToolCallReq[] }> {
  const maxTokens = opts.maxTokens ?? 1024;

  if (cfg.provider === 'anthropic') {
    const model = cfg.model ?? 'claude-3-5-sonnet-latest';
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
    const anthropicMessages: unknown[] = [];
    let pendingResults: unknown[] = [];
    const flushResults = () => {
      if (pendingResults.length) {
        anthropicMessages.push({ role: 'user', content: pendingResults });
        pendingResults = [];
      }
    };
    for (const m of messages) {
      if (m.role === 'system') continue;
      if (m.role === 'tool') {
        pendingResults.push({ type: 'tool_result', tool_use_id: m.toolCallId ?? '', content: m.content });
        continue;
      }
      flushResults();
      if (m.role === 'assistant') {
        const blocks: unknown[] = [];
        if (m.content) blocks.push({ type: 'text', text: m.content });
        for (const tc of m.toolCalls ?? []) {
          blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.args });
        }
        anthropicMessages.push({ role: 'assistant', content: blocks.length ? blocks : '' });
      } else {
        const imgs = (m.images ?? []).filter(Boolean);
        const content: unknown =
          imgs.length === 0
            ? m.content
            : [
                ...imgs.map((d) => {
                  const mm = d.match(/^data:([^;]+);base64,(.*)$/);
                  return {
                    type: 'image',
                    source: { type: 'base64', media_type: mm?.[1] ?? 'image/jpeg', data: mm?.[2] ?? d },
                  };
                }),
                { type: 'text', text: m.content },
              ];
        anthropicMessages.push({ role: 'user', content });
      }
    }
    flushResults();
    const body: Record<string, unknown> = {
      model,
      max_tokens: maxTokens,
      system,
      messages: anthropicMessages,
      // NOTE: extended `thinking` is intentionally NOT sent on tool rounds.
      // Anthropic requires prior thinking blocks to be replayed verbatim in
      // later turns; our loop only carries text+tool calls, so thinking
      // stays off in tool mode (prompt-level style still applies).
      ...(tools.length
        ? { tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })) }
        : {}),
    };
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': cfg.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`anthropic ${res.status}: ${await apiErrorBody(res)}`);
    const j = await res.json();
    const blocks: Array<Record<string, unknown>> = Array.isArray(j?.content) ? j.content : [];
    const text = blocks
      .filter((b) => b.type === 'text')
      .map((b) => String(b.text ?? ''))
      .join('');
    const toolCalls: ToolCallReq[] = blocks
      .filter((b) => b.type === 'tool_use')
      .map((b) => ({
        id: String(b.id ?? ''),
        name: String(b.name ?? ''),
        args: parseToolArgs(b.input),
      }));
    return { text, toolCalls };
  }

  if (cfg.provider === 'gemini') {
    const model = cfg.model?.trim() || 'gemini-3.8-flash';
    const url =
      'https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(model) + ':generateContent';
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
    const contents: unknown[] = [];
    for (const m of messages) {
      if (m.role === 'system') continue;
      if (m.role === 'tool') {
        let response: Record<string, unknown> = { output: m.content };
        try {
          const parsed = JSON.parse(m.content) as unknown;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            response = parsed as Record<string, unknown>;
          }
        } catch {
          /* keep {output} */
        }
        contents.push({
          role: 'user',
          parts: [{ functionResponse: { name: m.toolName ?? '', response } }],
        });
        continue;
      }
      const parts: Record<string, unknown>[] = [];
      if (m.role === 'assistant') {
        if (m.content) parts.push({ text: m.content });
        for (const tc of m.toolCalls ?? []) {
          parts.push({ functionCall: { name: tc.name, args: tc.args } });
        }
        contents.push({ role: 'model', parts });
      } else {
        if (m.content) parts.push({ text: m.content });
        for (const d of m.images ?? []) {
          const mm = d.match(/^data:([^;]+);base64,(.*)$/);
          parts.push({ inline_data: { mime_type: mm?.[1] ?? 'image/jpeg', data: mm?.[2] ?? d } });
        }
        contents.push({ role: 'user', parts });
      }
    }
    const generationConfig: Record<string, unknown> = {
      temperature: 0,
      maxOutputTokens: maxTokens,
    };
    if (cfg.thinking && /^gemini-(2\.5|[3-9])/.test(model)) {
      const budget = { low: 1024, medium: 8192, high: 24576 }[cfg.thinking];
      generationConfig.thinkingConfig = { thinkingBudget: budget };
      generationConfig.maxOutputTokens = Math.max(maxTokens, budget + 1024);
    }
    const body: Record<string, unknown> = {
      contents,
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      generationConfig,
      ...(tools.length
        ? {
            tools: [
              {
                functionDeclarations: tools.map((t) => ({
                  name: t.name,
                  description: t.description,
                  parameters: t.parameters,
                })),
              },
            ],
          }
        : {}),
    };
    let res: Response;
    for (let attempt = 0; ; attempt++) {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey },
        body: JSON.stringify(body),
      });
      if (res.ok || !(res.status === 503 || res.status === 429) || attempt >= 2) break;
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    }
    if (!res.ok) throw new Error(`gemini ${res.status}: ${await apiErrorBody(res)}`);
    const j = await res.json();
    const parts: Array<Record<string, unknown>> = j?.candidates?.[0]?.content?.parts ?? [];
    if (!parts.length) throw new Error('gemini empty response');
    const text = parts
      .filter((p) => typeof p.text === 'string')
      .map((p) => String(p.text))
      .join('');
    const toolCalls: ToolCallReq[] = [];
    parts.forEach((p, i) => {
      const fc = p.functionCall as { name?: string; args?: unknown } | undefined;
      if (fc?.name) {
        toolCalls.push({ id: `gemini-${i}`, name: fc.name, args: parseToolArgs(fc.args) });
      }
    });
    return { text, toolCalls };
  }

  // OpenAI-shaped family: adacode (relay), openai-compat, openai default.
  const openAiMessages = messages.map((m) => {
    if (m.role === 'tool') {
      return { role: 'tool', tool_call_id: m.toolCallId ?? '', content: m.content };
    }
    if (m.role === 'assistant') {
      return {
        role: 'assistant',
        content: m.content || null,
        ...(m.toolCalls?.length
          ? {
              tool_calls: m.toolCalls.map((tc) => ({
                id: tc.id,
                type: 'function',
                function: { name: tc.name, arguments: JSON.stringify(tc.args) },
              })),
            }
          : {}),
      };
    }
    const imgs = (m.images ?? []).filter(Boolean);
    const content: unknown =
      imgs.length === 0
        ? m.content
        : [
            { type: 'text', text: m.content },
            ...imgs.map((d) => ({ type: 'image_url', image_url: { url: d } })),
          ];
    return { role: m.role, content };
  });
  const openAiTools = tools.map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.parameters },
  }));

  let url: string;
  let headers: Record<string, string>;
  let model: string;
  let extra: Record<string, unknown> = {};
  if (cfg.provider === 'adacode' || (cfg.provider === 'openai-compat' && canonicalCompatBase(cfg.baseUrl) === legacyCompatBase)) {
    model = cfg.model ?? 'claude-opus-4-6';
    url = await getRelayUrl();
    headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` };
  } else if (cfg.provider === 'openai-compat') {
    model = cfg.model?.trim() || 'gpt-4o-mini';
    const rawBase = (cfg.baseUrl ?? '').trim() || 'https://api.openai.com/v1';
    const clean = rawBase.replace(/\/+$/, '');
    url = /\/v\d+(?:beta)?$/.test(clean) ? `${clean}/chat/completions` : `${clean}/v1/chat/completions`;
    headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` };
    extra = openaiReasoningEffort(model, cfg.thinking);
  } else {
    model = cfg.model ?? 'gpt-4o-mini';
    url = 'https://api.openai.com/v1/chat/completions';
    headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` };
    extra = openaiReasoningEffort(model, cfg.thinking);
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: maxTokens,
      ...extra,
      messages: openAiMessages,
      ...(openAiTools.length ? { tools: openAiTools, tool_choice: 'auto' } : {}),
    }),
  });
  if (!res.ok) throw new Error(`${cfg.provider} ${res.status}: ${await apiErrorBody(res)}`);
  const j = await res.json();
  const msg = j?.choices?.[0]?.message ?? {};
  const toolCalls: ToolCallReq[] = Array.isArray(msg.tool_calls)
    ? msg.tool_calls.map((tc: { id?: string; function?: { name?: string; arguments?: unknown } }) => ({
        id: String(tc.id ?? ''),
        name: String(tc.function?.name ?? ''),
        args: parseToolArgs(tc.function?.arguments),
      }))
    : [];
  return { text: typeof msg.content === 'string' ? msg.content : '', toolCalls };
}

// ---------------------------------------------------------------------------
// Unified entry point
// ---------------------------------------------------------------------------

export async function categorize(
  input: CategorizeInput,
  categories: Category[],
  llm?: LLMConfig,
): Promise<CategorizeResult> {
  // Tier 1 is always computed; it's the guaranteed fallback.
  const dictResult = categorizeByDictionary(input, categories);
  if (llm && llm.apiKey) {
    try {
      return await categorizeByLLM(input, categories, llm);
    } catch {
      // fall through to dictionary
    }
  }
  return dictResult;
}

// ---------------------------------------------------------------------------
// Key health check — a minimal one-token call so Settings can confirm a key
// actually works before the user relies on it. Returns { ok, detail } where
// detail carries the provider's own error message on failure (key problems,
// quota, model not found). The key never leaves this function's scope.
// ---------------------------------------------------------------------------

export async function testLLMKey(
  cfg: LLMConfig,
): Promise<{ ok: boolean; detail: string }> {
  try {
    const out = await callLLM(cfg, 'Reply with exactly: OK', 'ping', []);
    if (out.trim()) return { ok: true, detail: 'Connected' };
    return { ok: false, detail: 'Empty response from the model' };
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message : String(e) };
  }
}

export const __test = { RULES, categorizeByDictionary, categorizeByLLM, callLLM, testLLMKey };
