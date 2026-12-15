import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(new URL(import.meta.url)));
const invSrc = readFileSync(join(here, '..', 'src', 'views', 'InvestmentsView.tsx'), 'utf8');

describe('Portfolio navigation', () => {
  it('starts with account setup for an empty vault and overview for an existing portfolio', () => {
    expect(invSrc).toContain("vault.accounts.length ? 'overview' : 'accounts'");
    expect(invSrc).toContain("useState<PageSection>(readSection)");
    expect(invSrc).toContain("section === 'overview' && hasAccounts");
  });

  it('puts the account creation action ahead of the overview metrics', () => {
    expect(invSrc.indexOf("onClick={() => showSection('add')}")).toBeLessThan(invSrc.indexOf('kpi-grid-4'));
    expect(invSrc).toContain('Add investment account');
  });

  it('exposes Overview and Accounts & Holdings separately from the tools', () => {
    expect(invSrc).toContain('aria-label="Portfolio views"');
    expect(invSrc).toContain("onClick={() => showSection('overview')}");
    expect(invSrc).toContain("onClick={() => showSection('accounts')}");
  });

  it('offers advanced sections without including account management in the tools picker', () => {
    expect(invSrc).toContain('aria-label="Portfolio tools"');
    const options = invSrc.slice(invSrc.indexOf('const toolOptions'), invSrc.indexOf('const usdToBase'));
    for (const value of ['rebalancer', 'breakdown', 'strategy', 'tools', 'fire']) {
      expect(options).toContain(`value: '${value}'`);
    }
    expect(options).not.toContain("value: 'add'");
    expect(options).not.toContain("value: 'accounts'");
  });

  it('opens holding entry from the selected account', () => {
    expect(invSrc).toContain('onClick={() => openHolding(a.id)}');
    expect(invSrc).toMatch(/setAccountId\(id\);\s+showSection\('holding'\);/);
    expect(invSrc).toContain("{section === 'holding' && (");
  });

  it('keeps useful empty states for accounts, holdings, and data-dependent tools', () => {
    expect(invSrc).toContain('No accounts yet');
    expect(invSrc).toContain('No holdings yet');
    expect(invSrc).toContain("{section === 'rebalancer' && investRows.length === 0 &&");
    expect(invSrc).toContain("{section === 'breakdown' && accountRows.length === 0 &&");
  });
});
