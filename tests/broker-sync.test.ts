import { describe, expect, it, vi } from 'vitest';
import { parseBrokerScreenshot } from '../src/ai/brokerSync';
import { callLLM, type LLMConfig } from '../src/ai/categorize';

vi.mock('../src/ai/categorize', () => ({ callLLM: vi.fn() }));

const accounts = [
  { id: 'monthly', platformName: 'Stashaway Monthly Portofolio' },
  { id: 'simple', platformName: 'Stashaway Simple' },
  { id: 'usd', platformName: 'Stahsaway USD Cash Yield' },
  { id: 'hata', platformName: 'HATA' },
];

function parse(rows: Record<string, unknown>[], candidates = accounts) {
  vi.mocked(callLLM).mockResolvedValueOnce(JSON.stringify({ accounts: rows }));
  return parseBrokerScreenshot({} as LLMConfig, 'data:image/png;base64,', candidates, 'MYR');
}

describe('broker screenshot account matching', () => {
  it('routes cropped StashAway labels by visible evidence even when the vision model suggests the wrong account', async () => {
    const rows = await parse([
      { accountName: 'Monthly Portofolio', subtitle: 'Aggressive', currentValueBase: 45000.55, pnlBase: -2000.20 },
      { accountName: '4 Months Emergency Funds…', subtitle: 'Earning 3.40% p.a.', matchedKnownName: 'Stahsaway USD Cash Yield', currentValueBase: 25000.44, pnlBase: 1000.33 },
      { accountName: '2 Months Emergency Funds (…', subtitle: 'Ultra-low risk', matchedKnownName: 'Stashaway Simple', currentValueBase: 6000.11, pnlBase: -150.66 },
    ]);
    expect(rows.map((row) => [row.matchedAccountId, row.currentValueBase, row.pnlBase]))
      .toEqual([['monthly', 45000.55, -2000.20], ['simple', 25000.44, 1000.33], ['usd', 6000.11, -150.66]]);
  });

  it('leaves conflicting rows and unsupported model matches for manual review', async () => {
    const rows = await parse([
      { accountName: 'HATA', currentValueBase: 10 },
      { accountName: 'HATA', currentValueBase: 20 },
      { accountName: 'Portfolio total', matchedKnownName: 'HATA', currentValueBase: 30 },
    ]);
    expect(rows.map((row) => row.matchedAccountId)).toEqual([null, null]);
  });

  it('keeps ambiguous duration aliases unmatched when multiple accounts have the same product name', async () => {
    const [row] = await parse(
      [{ accountName: '4 Months Emergency Funds...', currentValueBase: 12 }],
      [...accounts, { id: 'second-simple', platformName: 'Stashaway Simple Savings' }],
    );
    expect(row.matchedAccountId).toBeNull();
  });
});
