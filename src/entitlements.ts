// Released user features are available to all accounts during the open beta.
// A future paid rollout must explicitly change this policy, not a vault field.

export type Tier = 'free' | 'pro';

/** Features that are always available, on any tier. */
export const FREE_FEATURES = [
  'expenses',
  'manual-capture',
  'ocr-receipt',
  'pdf-statement-import',
  'csv-export-expenses',
  'csv-export-investments',
  'networth-snapshot',
  'rule-engine-advisor',
  'budgets',
  'recurring-bills',
  'debt-payoff',
  'cashflow-forecast',
  'emergency-reserve',
  'multi-currency',
] as const;

/** Features planned for a future Pro tier; available during beta. */
export const PRO_FEATURES = [
  'llm-coach',
  'csv-export-pnl',
  'rebalance-alerts',
  'dividends',
  'savings-goals',
  'csv-import-extended',
] as const;

export interface Entitlements {
  tier: Tier;
  has: (feature: string) => boolean;
}

/** Effective entitlement policy, not a persisted billing or account mutation. */
export function makeEntitlements(_storedTier: Tier): Entitlements {
  const released = new Set<string>([...FREE_FEATURES, ...PRO_FEATURES]);
  return {
    tier: DEFAULT_TIER,
    has: (feature: string) => released.has(feature),
  };
}

/** Open beta: all regular released features unlocked for every account. */
export const DEFAULT_TIER: Tier = 'pro';
