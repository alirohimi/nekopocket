import { describe, expect, it } from 'vitest';
import type { InvestmentAccount, Contribution } from '../src/domain/types';
import type { PnlAccount } from '../src/insights/autoinvest';
import { selectInvestmentValuation } from '../src/insights/portfolioStatementValue';
import type { PublicStashAwayMarket } from '../src/services/stashawayMarket';

const now = Date.parse('2026-12-17T05:00Z');
const fund: InvestmentAccount = {
  id: 'fund', platformName: 'Synthetic fund', accountType: 'robo',
  baseCurrencyValue: 2100, initialDepositBase: 2500, lastUpdated: 0,
  stashAwayStatement: { portfolioName: 'Example', statementUsdMyr: 4,
    anchor: { asOf: '2026-11-30', verifiedMyr: 2400,
      holdings: [{ securityId: 'GLDM', currency: 'USD', units: 8 }],
      cash: [{ currency: 'USD', amount: 20 }] } },
};
const row = (account: InvestmentAccount, valueBase = 2100): PnlAccount => ({
  account, valueBase, capitalBase: 2500, costBase: 2300,
  pnlBase: valueBase - 2500, returnPct: (valueBase - 2500) / 25,
  costPnlBase: valueBase - 2300, costReturnPct: (valueBase - 2300) / 23,
});
const cash = row({ id: 'cash', platformName: 'Savings', accountType: 'cash',
  baseCurrencyValue: 100, lastUpdated: now }, 100);
const sleeve = row({ ...fund, id: 'sleeve', isSubView: true }, 500);
const market: PublicStashAwayMarket = {
  prices: [{ securityId: 'GLDM', currency: 'USD', close: 70, asOf: '2026-12-16', kind: 'closing-price' }],
  rates: [{ currency: 'USD', myrPerUnit: 4.1, asOf: '2026-12-16' }],
};

describe('Display valuation: one value and data source per account', () => {
  it('uses dated market data and does not double-count sleeves or edit the vault', () => {
    const rows = [row(fund), cash, sleeve];
    const before = JSON.stringify(rows);
    const result = selectInvestmentValuation(rows, null, 'MYR', [], market, now);
    expect(result.totalValueBase).toBe(2478);
    expect(result.accounts[0]).toMatchObject({ valueBase: 2378, pnlBase: -122,
      provenance: { source: 'market-estimate', asOf: '2026-12-16', stale: false } });
    expect(result.accounts[1].valueBase).toBe(100);
    expect(result.accounts[2].valueBase).toBe(500);
    expect(JSON.stringify(rows)).toBe(before);
  });

  it('shows the saved statement and date when closes or matching FX are missing', () => {
    const missing = { ...market, rates: [] };
    expect(selectInvestmentValuation([row(fund)], null, 'MYR', [], missing, now).accounts[0])
      .toMatchObject({ valueBase: 2400, pnlBase: -100,
        provenance: { source: 'broker-statement', asOf: '2026-11-30', stale: true } });
    expect(selectInvestmentValuation([row(fund)], null, 'USD', [], missing, now).totalValueBase).toBe(600);
    expect(selectInvestmentValuation([row(fund)], null, 'IDR', [], missing, now).totalValueBase).toBe(2100);
  });

  it('keeps an eligible newer manual snapshot and never reapplies an outdated statement after money moved', () => {
    const manual = row({ ...fund, brokerValueBase: 2350, brokerValueAt: now - 1000 }, 2350);
    expect(selectInvestmentValuation([manual], null, 'MYR', [], market, now).accounts[0])
      .toMatchObject({ valueBase: 2350, provenance: { source: 'manual', asOf: '2026-12-17' } });
    const deposit: Contribution = { id: 'new', accountId: 'fund', amount: 100, amountBase: 100,
      currency: 'MYR', fxRate: 1, date: now - 5000 };
    expect(selectInvestmentValuation([row(fund)], null, 'MYR', [deposit], null, now).accounts[0])
      .toMatchObject({ valueBase: 2100, provenance: { source: 'tracked', stale: true } });
  });

  it('does not label modeled yields as the manual snapshot', () => {
    const yieldAccount = row({ ...cash.account, brokerValueBase: 110, brokerValueAt: now - 86_400_000 }, 112);
    expect(selectInvestmentValuation([yieldAccount], null, 'MYR', [], null, now).accounts[0])
      .toMatchObject({ provenance: { source: 'market-estimate', asOf: '2026-12-16' } });
  });
});
