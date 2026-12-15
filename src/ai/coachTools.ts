// ============================================================================
// OmniFlow — Coach native tool-calling executors (2026-12-15).
//
// Read tools run locally over the decrypted vault (the same data the brief
// is built from); the one write-shaped tool, `propose_action`, never writes
// — it validates through the same `parseAction` gate as the [ACTION:]
// marker contract and hands the validated action back to the confirm card.
// `sync_holdings` is intentionally NOT proposable here (local diff only).
// ============================================================================

import type { CoachBrief, CoachContext } from './coach';
import { parseAction, type Action } from './actions';
import type { ToolDef } from './categorize';

export const COACH_TOOL_DEFS: ToolDef[] = [
  {
    name: 'search_expenses',
    description:
      'Search the user\'s expense ledger (all history) by merchant, category, date range, or amount. Returns matching transactions with their ids — use these ids for edit/delete proposals.',
    parameters: {
      type: 'object',
      properties: {
        merchant: { type: 'string', description: 'Merchant name fragment, e.g. "GrabFood"' },
        category: { type: 'string', description: 'Exact category name from the user\'s categories' },
        from: { type: 'string', description: 'Start date YYYY-MM-DD (inclusive)' },
        to: { type: 'string', description: 'End date YYYY-MM-DD (inclusive)' },
        minAmount: { type: 'number', description: 'Minimum amount in base currency' },
        maxAmount: { type: 'number', description: 'Maximum amount in base currency' },
        limit: { type: 'number', description: 'Max rows to return (1-25, default 25)' },
      },
    },
  },
  {
    name: 'spending_summary',
    description:
      'All-history spending analytics: monthly totals (last 12 months with data), top categories and merchants, income totals, largest transactions, and ledger coverage.',
    parameters: {
      type: 'object',
      properties: {
        months: { type: 'number', description: 'How many of the most recent months to include (default 12)' },
      },
    },
  },
  {
    name: 'portfolio_overview',
    description:
      'Complete portfolio picture: every account with value/deposits/P&L, top holdings with values and P&L, and the emergency reserve position.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'account_detail',
    description: 'One account by id (from portfolio_overview): its row plus all its holdings with values and P&L.',
    parameters: {
      type: 'object',
      properties: {
        accountId: { type: 'string', description: 'The account id from portfolio_overview' },
      },
      required: ['accountId'],
    },
  },
  {
    name: 'propose_action',
    description:
      'Propose a data change for the user to confirm. Pass the action object exactly in one of these shapes: add_expense {amount,currency,category,merchant,paymentMethod,date}, edit_expense {targetId,patches}, delete_expense {targetId}, holding_patch {targetId,patches}, add_holdings {accountId,holdings:[{symbol,assetClass,currency,units,entryPrice}]}. Nothing is applied by this tool — the user confirms in the UI. Returns {proposed:true} or {proposed:false,reason} — correct yourself and retry if rejected.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', description: 'One of: add_expense, edit_expense, delete_expense, holding_patch, add_holdings' },
      },
      required: ['action'],
      additionalProperties: true,
    },
  },
];

const round2 = (n: number): number => Math.round(n * 100) / 100;

export interface CoachToolExecutor {
  execute: (name: string, args: Record<string, unknown>) => unknown;
}

/** Build executors bound to one vault snapshot + brief. Mirrors the
 *  deterministic grounding rules of the pack path: same numbers, no writes. */
export function buildCoachTools(ctx: CoachContext, brief: CoachBrief): CoachToolExecutor {
  const execute = (name: string, args: Record<string, unknown>): unknown => {
    switch (name) {
      case 'search_expenses': {
        const merchant = typeof args.merchant === 'string' ? args.merchant.toLowerCase() : '';
        const category = typeof args.category === 'string' ? args.category.toLowerCase() : '';
        const fromTs = typeof args.from === 'string' ? Date.parse(`${args.from}T00:00:00Z`) : NaN;
        const toTs = typeof args.to === 'string' ? Date.parse(`${args.to}T23:59:59Z`) : NaN;
        const minAmount = typeof args.minAmount === 'number' && Number.isFinite(args.minAmount) ? args.minAmount : null;
        const maxAmount = typeof args.maxAmount === 'number' && Number.isFinite(args.maxAmount) ? args.maxAmount : null;
        const limitRaw = typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.floor(args.limit) : 25;
        const limit = Math.min(25, Math.max(1, limitRaw));
        const rows = ctx.expenses
          .filter((e) => {
            if (merchant && !(e.merchant ?? '').toLowerCase().includes(merchant)) return false;
            if (category && e.category.toLowerCase() !== category) return false;
            if (Number.isFinite(fromTs) && !(Number.isFinite(e.timestamp) && e.timestamp >= fromTs)) return false;
            if (Number.isFinite(toTs) && !(Number.isFinite(e.timestamp) && e.timestamp <= toTs)) return false;
            if (minAmount != null && !(Number.isFinite(e.baseAmount) && e.baseAmount >= minAmount)) return false;
            if (maxAmount != null && !(Number.isFinite(e.baseAmount) && e.baseAmount <= maxAmount)) return false;
            return true;
          })
          .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0))
          .slice(0, limit)
          .map((e) => ({
            id: e.id,
            merchant: e.merchant ?? '',
            category: e.category,
            amountBase: round2(e.baseAmount),
            currency: e.originalCurrency,
            when: Number.isFinite(e.timestamp) ? new Date(e.timestamp).toISOString().slice(0, 10) : '',
          }));
        return rows;
      }
      case 'spending_summary': {
        const sh = brief.spendingHistory;
        if (!sh) return { error: 'No spending history available yet.' };
        const monthsRaw = typeof args.months === 'number' && Number.isFinite(args.months) ? Math.floor(args.months) : 12;
        const months = sh.months.slice(-Math.min(24, Math.max(1, monthsRaw)));
        return { ...sh, months };
      }
      case 'portfolio_overview': {
        const holdings = [...(brief.holdingsDetail ?? [])]
          .sort((a, b) => b.valueBase - a.valueBase)
          .slice(0, 25);
        return {
          baseCurrency: brief.baseCurrency,
          netWorthBase: brief.netWorthBase,
          portfolioReturnPct: brief.portfolioReturnPct,
          accounts: brief.accountsDetail ?? [],
          holdings,
          emergency: brief.emergency ?? null,
          emergencyLines: brief.emergencyLines ?? [],
        };
      }
      case 'account_detail': {
        const accountId = typeof args.accountId === 'string' ? args.accountId : '';
        const account = (brief.accountsDetail ?? []).find((a) => a.id === accountId);
        if (!account) {
          return { error: `Unknown accountId "${accountId}". Use an id from portfolio_overview.` };
        }
        return {
          account,
          holdings: (brief.holdingsDetail ?? []).filter((h) => h.accountId === accountId),
        };
      }
      case 'propose_action': {
        const parsed = parseAction(`[ACTION:${JSON.stringify(args)}]`, {
          categories: ctx.categories,
          accountIds: ctx.accounts.map((a) => a.id),
        });
        if (parsed.ok && parsed.action) {
          return { proposed: true, action: parsed.action as Action };
        }
        return { proposed: false, reason: parsed.reason ?? 'Invalid action.' };
      }
      default:
        return { error: `Unknown tool "${name}". Available: ${COACH_TOOL_DEFS.map((t) => t.name).join(', ')}.` };
    }
  };
  return { execute };
}
