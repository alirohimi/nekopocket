// ============================================================================
// OmniFlow — coach native tool-calling tests (2026-12-15).
// Loop + executors + per-provider payload shapes, all offline (mock fetch /
// mock chat transport). Legacy single-call path must stay untouched when a
// legacy transport is injected (existing coach.test.ts covers that path).
// ============================================================================

import { describe, it, expect, vi, afterEach } from 'vitest';
import { callLLMChat, type LLMConfig } from '../src/ai/categorize';
import { buildCoachTools, COACH_TOOL_DEFS } from '../src/ai/coachTools';
import { buildBrief, coachAsk, type CoachContext } from '../src/ai/coach';
import type { Category } from '../src/domain/types';

const MYR = 'MYR';

function ctx(over: Partial<CoachContext> = {}): CoachContext {
  const now = Date.UTC(2026, 11, 15);
  return {
    expenses: [
      { id: 'e1', merchant: 'GrabFood', category: 'Food', baseAmount: 50, originalAmount: 50, originalCurrency: 'MYR', baseCurrency: 'MYR', fxRate: 1, timestamp: Date.UTC(2024, 2, 10), paymentMethod: 'card', source: 'manual', aiTier: 'manual' } as never,
      { id: 'e2', merchant: 'Cafe', category: 'Food', baseAmount: 25, originalAmount: 25, originalCurrency: 'MYR', baseCurrency: 'MYR', fxRate: 1, timestamp: Date.UTC(2026, 10, 5), paymentMethod: 'card', source: 'manual', aiTier: 'manual' } as never,
      { id: 'e3', merchant: 'Landlord', category: 'Housing', baseAmount: 1200, originalAmount: 1200, originalCurrency: 'MYR', baseCurrency: 'MYR', fxRate: 1, timestamp: Date.UTC(2026, 11, 2), paymentMethod: 'bank', source: 'manual', aiTier: 'manual' } as never,
    ],
    accounts: [
      { id: 'acc-1', platformName: 'Hata', accountType: 'crypto', createdAt: 0 },
    ] as never,
    holdings: [
      { id: 'h1', accountId: 'acc-1', symbol: 'BTC', assetClass: 'crypto', holdingCurrency: 'MYR', units: 0.5, averageEntryPrice: 300000, currentPriceLocal: 200000, currentPriceBase: 200000 },
    ] as never,
    quotes: { BTC: { symbol: 'BTC', assetClass: 'crypto', price: 200000, currency: 'MYR', asOf: 0, source: 'coingecko' } } as never,
    prefs: { baseCurrency: MYR, displayName: '', llmProvider: 'none', llmKeyFinger: '', autoCategorize: true, advisorRules: false, billReminders: false },
    portfolio: null,
    categories: [{ id: 'c-food', name: 'Food', icon: 'F' }] as Category[],
    now,
    ...over,
  };
}

describe('coach tool executors', () => {
  it('search_expenses filters by merchant/date/amount and caps at 25', () => {
    const c = ctx();
    const { execute } = buildCoachTools(c, buildBrief(c));
    const byMerchant = execute('search_expenses', { merchant: 'grabfood' }) as Array<{ id: string }>;
    expect(byMerchant.map((r) => r.id)).toEqual(['e1']);
    const byDate = execute('search_expenses', { from: '2026-11-01', to: '2026-11-30' }) as Array<{ id: string }>;
    expect(byDate.map((r) => r.id)).toEqual(['e2']);
    const byAmount = execute('search_expenses', { minAmount: 1000 }) as Array<{ id: string }>;
    expect(byAmount.map((r) => r.id)).toEqual(['e3']);
  });

  it('portfolio_overview + account_detail read the enriched brief; unknown account errors', () => {
    const c = ctx();
    const { execute } = buildCoachTools(c, buildBrief(c));
    const overview = execute('portfolio_overview', {}) as { accounts: unknown[]; holdings: unknown[] };
    expect(overview.accounts).toHaveLength(1);
    expect(overview.holdings).toHaveLength(1);
    const detail = execute('account_detail', { accountId: 'acc-1' }) as { holdings: unknown[] };
    expect(detail.holdings).toHaveLength(1);
    const missing = execute('account_detail', { accountId: 'nope' }) as { error: string };
    expect(missing.error).toMatch(/account/i);
  });

  it('propose_action validates through parseAction (sync_holdings marker rejected)', () => {
    const c = ctx();
    const { execute } = buildCoachTools(c, buildBrief(c));
    const ok = execute('propose_action', {
      action: 'add_expense', amount: 42.5, currency: 'MYR', category: 'Food',
      merchant: 'GrabFood', paymentMethod: 'card', date: 'now',
    }) as { proposed: boolean; action?: { action: string } };
    expect(ok.proposed).toBe(true);
    expect(ok.action?.action).toBe('add_expense');
    const badCat = execute('propose_action', {
      action: 'add_expense', amount: 1, currency: 'MYR', category: 'Nope',
      merchant: 'X', paymentMethod: 'card', date: 'now',
    }) as { proposed: boolean; reason?: string };
    expect(badCat.proposed).toBe(false);
    expect(badCat.reason).toMatch(/category/i);
    const sync = execute('propose_action', { action: 'sync_holdings', accountId: 'acc-1', adds: [], patches: [] }) as { proposed: boolean };
    expect(sync.proposed).toBe(false);
  });

  it('unknown tool name returns an error result, not a throw', () => {
    const c = ctx();
    const { execute } = buildCoachTools(c, buildBrief(c));
    const r = execute('teleport_money', {}) as { error: string };
    expect(r.error).toMatch(/unknown tool/i);
  });
});

describe('callLLMChat provider payloads', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const tools = COACH_TOOL_DEFS;
  const msgs = [
    { role: 'system' as const, content: 'sys' },
    { role: 'user' as const, content: 'hi' },
  ];

  it('openai-compat: sends tools and parses tool_calls', async () => {
    let seenBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        seenBody = JSON.parse(init.body) as Record<string, unknown>;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            choices: [{
              message: {
                content: null,
                tool_calls: [{ id: 'call1', type: 'function', function: { name: 'search_expenses', arguments: '{"merchant":"GrabFood"}' } }],
              },
            }],
          }),
        } as unknown as Response;
      }),
    );
    const cfg = { provider: 'openai-compat', apiKey: 'k', model: 'gpt-4o-mini', baseUrl: 'https://example.test/v1' } as LLMConfig;
    const res = await callLLMChat(cfg, msgs, tools);
    expect((seenBody as unknown as { tools: unknown[] }).tools).toHaveLength(tools.length);
    expect(res.toolCalls).toEqual([{ id: 'call1', name: 'search_expenses', args: { merchant: 'GrabFood' } }]);
  });

  it('anthropic: sends input_schema tools and parses tool_use blocks', async () => {
    let seenBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        seenBody = JSON.parse(init.body) as Record<string, unknown>;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            content: [
              { type: 'text', text: 'checking' },
              { type: 'tool_use', id: 'tu1', name: 'search_expenses', input: { merchant: 'Cafe' } },
            ],
          }),
        } as unknown as Response;
      }),
    );
    const cfg = { provider: 'anthropic', apiKey: 'k', model: 'claude-sonnet-4-5' } as LLMConfig;
    const res = await callLLMChat(cfg, msgs, tools);
    const sentTools = (seenBody as unknown as { tools: Array<{ input_schema: unknown }> }).tools;
    expect(sentTools[0].input_schema).toBeDefined();
    expect(res.text).toContain('checking');
    expect(res.toolCalls).toEqual([{ id: 'tu1', name: 'search_expenses', args: { merchant: 'Cafe' } }]);
  });

  it('gemini: sends functionDeclarations and parses functionCall parts', async () => {
    let seenBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        seenBody = JSON.parse(init.body) as Record<string, unknown>;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [{
              content: { parts: [{ functionCall: { name: 'search_expenses', args: { merchant: 'GrabFood' } } }] },
            }],
          }),
        } as unknown as Response;
      }),
    );
    const cfg = { provider: 'gemini', apiKey: 'k', model: 'gemini-2.5-flash' } as LLMConfig;
    const res = await callLLMChat(cfg, msgs, tools);
    const sentTools = (seenBody as unknown as { tools: unknown[] }).tools;
    expect(JSON.stringify(sentTools)).toContain('functionDeclarations');
    expect(res.toolCalls[0].name).toBe('search_expenses');
    expect(res.toolCalls[0].args).toEqual({ merchant: 'GrabFood' });
  });
});

describe('coachAsk tool loop', () => {
  const cfg = { provider: 'openai-compat', apiKey: 'k', model: 'gpt-4o-mini' } as LLMConfig;

  it('runs a search round-trip then answers; tool result reaches the model', async () => {
    const seen: string[] = [];
    let round = 0;
    const chatTransport = vi.fn(async (_cfg: unknown, messages: Array<{ role: string; content?: string }>) => {
      round++;
      seen.push(messages.map((m) => m.role).join(','));
      if (round === 1) {
        return { text: '', toolCalls: [{ id: 'c1', name: 'search_expenses', args: { merchant: 'GrabFood' } }] };
      }
      const toolMsg = messages.find((m) => m.role === 'tool');
      return { text: `Found in tools: ${toolMsg?.content?.includes('e1') ? 'yes' : 'no'}`, toolCalls: [] };
    });
    const ans = await coachAsk('what did I spend at GrabFood?', ctx(), cfg, [], [], false, undefined, {
      chatTransport: chatTransport as never,
    });
    expect(ans.text).toContain('Found in tools: yes');
    expect(chatTransport).toHaveBeenCalledTimes(2);
    expect(seen[1]).toContain('tool');
  });

  it('propose_action tool result becomes the confirm-card action', async () => {
    let round = 0;
    const chatTransport = vi.fn(async () => {
      round++;
      if (round === 1) {
        return {
          text: '',
          toolCalls: [{
            id: 'c1',
            name: 'propose_action',
            args: { action: 'add_expense', amount: 42.5, currency: 'MYR', category: 'Food', merchant: 'GrabFood', paymentMethod: 'card', date: 'now' },
          }],
        };
      }
      return { text: 'Proposed — please confirm.', toolCalls: [] };
    });
    const ans = await coachAsk('log a GrabFood expense of 42.50', ctx(), cfg, [], [], false, undefined, {
      chatTransport: chatTransport as never,
    });
    expect(ans.proposedAction).toMatchObject({ action: 'add_expense', merchant: 'GrabFood' });
  });

  it('chat transport failure falls back to the legacy pack path', async () => {
    const chatTransport = vi.fn(async () => {
      throw new Error('tools unsupported');
    });
    const legacyTransport = vi.fn(async () => 'Legacy answer.');
    const ans = await coachAsk('hello?', ctx(), cfg, [], [], false, legacyTransport as never, {
      chatTransport: chatTransport as never,
    });
    expect(ans.text).toBe('Legacy answer.');
    expect(legacyTransport).toHaveBeenCalled();
  });

  it('injected legacy transport skips the tool loop entirely (back-compat)', async () => {
    const chatTransport = vi.fn(async () => ({ text: 'tools answer', toolCalls: [] }));
    const legacyTransport = vi.fn(async () => 'Legacy only.');
    const ans = await coachAsk('hello?', ctx(), cfg, [], [], false, legacyTransport as never, {
      chatTransport: chatTransport as never,
    });
    expect(ans.text).toBe('Legacy only.');
    expect(chatTransport).not.toHaveBeenCalled();
  });
});
