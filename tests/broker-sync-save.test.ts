import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { brokerSyncChanges, type BrokerSyncDraft } from '../src/insights/brokerSyncChanges';

const seed: BrokerSyncDraft = { brokerValue: '400', invested: '350', annualYield: '3.4', currency: 'MYR' };
const none = { brokerValue: false, brokerSettings: false, invested: false };
const change = (draft: Partial<BrokerSyncDraft>, manual = true) => brokerSyncChanges(seed, { ...seed, ...draft }, manual);

describe('savable broker sync changes', () => {
  it('ignores prefilled values, equivalent formatting, and reverted edits', () => {
    expect(change({})).toEqual(none);
    expect(change({ brokerValue: '400.00', invested: '350.0', annualYield: '3.40', currency: 'myr' })).toEqual(none);
    expect(change({ brokerValue: '450' }).brokerValue).toBe(true);
    expect(change({ brokerValue: '400' })).toEqual(none);
  });
  it('recognizes valid deposit and broker configuration changes independently', () => {
    expect(change({ invested: '360' })).toEqual({ ...none, invested: true });
    expect(change({ annualYield: '4' })).toEqual({ ...none, brokerSettings: true });
    expect(change({ annualYield: '' })).toEqual({ ...none, brokerSettings: true });
    expect(change({ currency: 'USD' })).toEqual({ ...none, brokerSettings: true });
  });
  it('recognizes Estimate only when it can clear an existing stored manual value', () => {
    expect(change({ brokerValue: '' })).toEqual({ ...none, brokerValue: true });
    expect(change({ brokerValue: '' }, false)).toEqual(none);
  });
  it('does not enable Save for invalid or unusable numeric edits', () => {
    expect(change({ brokerValue: '12oops' })).toEqual(none);
    expect(change({ brokerValue: '0' })).toEqual(none);
    expect(change({ invested: '' })).toEqual(none);
    expect(change({ invested: '-1', annualYield: '-5' })).toEqual(none);
    expect(brokerSyncChanges({ ...seed, brokerValue: '' }, { ...seed, brokerValue: '', currency: 'USD' }, false)).toEqual(none);
  });
});

it('wires the same pending changes into the manual Save button and handler', () => {
  const view = readFileSync('src/views/InvestmentsView.tsx', 'utf8');
  expect(view).toContain('disabled={aiScanning || costSaving || !pendingBrokerChanges.size}');
  expect(view).toContain('if (aiScanning || costSaving || !pendingBrokerChanges.size) return;');
});
