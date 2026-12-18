// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StashAwayStatementPreview } from '../src/components/StashAwayStatementPreview';
import { syntheticMixedStatementText, syntheticStatementText } from './fixtures/stashaway-statement';

const extract = vi.hoisted(() => vi.fn());
vi.mock('../src/services/pdf', () => ({ extractPdfText: extract }));
import { applyStashAwayStatements, type StashAwayStatementPick } from '../src/insights/stashawayStatementSave';
const onConfirm = vi.fn<(picks: readonly StashAwayStatementPick[]) => void>();
const onDone = vi.fn();
const accounts = [
  { id:'investment', platformName:'Team savings', accountType:'robo' as const, baseCurrencyValue:100, lastUpdated:100 },
  { id:'cash', platformName:'Sample MYR Cash', accountType:'cash' as const, baseCurrencyValue:100, lastUpdated:100 },
];
let root: Root;
let el: HTMLDivElement;
const pdf = () => new File(['%PDF-1.7'], 'synthetic.pdf', {type:'application/pdf'});
const saveButton = () => [...el.querySelectorAll('button')].find(x => /^Save .*portfolio/.test(x.textContent ?? ''));
const destination = (name: string) => [...el.querySelectorAll('select')].find(x => x.getAttribute('aria-label') === `Save ${name} to`)!;
async function selectFile(file: File) {
  const input = el.querySelector<HTMLInputElement>('input[type=file]')!;
  Object.defineProperty(input,'files',{configurable:true,value:[file]});
  await act(async () => { input.dispatchEvent(new Event('change',{bubbles:true})); });
}
function changeAccount(name: string, id: string) {
  const select = destination(name);
  act(() => { select.value=id; select.dispatchEvent(new Event('change',{bubbles:true})); });
}

describe('StashAway statement batch preview', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    extract.mockReset();
    onConfirm.mockReset();
    el=document.createElement('div');
    document.body.appendChild(el);
    root=createRoot(el);
    act(() => root.render(createElement(StashAwayStatementPreview,{accounts,onConfirm,onDone})));
  });
  afterEach(() => {
    act(() => root.unmount());
    el.remove();
    vi.unstubAllGlobals();
  });

  it('shows and maps both portfolios from one PDF and confirms both in one call', async () => {
    extract.mockResolvedValueOnce(syntheticMixedStatementText);
    await selectFile(pdf());
    expect(extract).toHaveBeenCalledTimes(1);
    expect(destination('Team savings').value).toBe('investment');
    expect(destination('Sample MYR Cash').value).toBe('cash');
    expect(el.textContent).toMatch(/MYR\s*369\.00/);
    expect(el.textContent).toContain('Your existing balances won’t be overwritten');
    expect(el.textContent).toContain('ABCD');
    expect(el.textContent).toContain('Monthly investment report');
    expect(el.textContent).toMatch(/Sample Mismatched.*balances do not match/);
    expect(el.textContent).toMatch(/Sample Cash Yield.*no matching portfolio summary/);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(saveButton()?.textContent).toBe('Save 2 portfolios');
    act(() => saveButton()!.click());
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith([
      {accountId:'investment',statement:expect.objectContaining({portfolioName:'Team savings'})},
      {accountId:'cash',statement:expect.objectContaining({portfolioName:'Sample MYR Cash'})},
    ]);
  });

  it('blocks an unmapped or duplicate destination until resolved or deliberately unchecked', async () => {
    extract.mockResolvedValueOnce(syntheticMixedStatementText);
    await selectFile(pdf());
    changeAccount('Sample MYR Cash','');
    expect(saveButton()?.disabled).toBe(true);
    const occupied = [...destination('Sample MYR Cash').options].find(o => o.value === 'investment');
    expect(!occupied || occupied.disabled).toBe(true);
    expect(saveButton()?.disabled).toBe(true);
    expect(onConfirm).not.toHaveBeenCalled();
    act(() => [...el.querySelector('[aria-label="Portfolio: Sample MYR Cash"]')!.querySelectorAll('button')].find(b => b.textContent === 'Skip this portfolio')!.click());
    expect(saveButton()?.textContent).toBe('Save 1 portfolio');
    act(() => saveButton()!.click());
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith([
      { accountId:'investment', statement:expect.objectContaining({portfolioName:'Team savings'}) },
    ]);
  });

  it('offers an alias as an explicit action and shows Done only once the account updates', async () => {
    const renamed = [{...accounts[0], platformName:'StashAway – Team savings'}];
    act(() => root.render(createElement(StashAwayStatementPreview,{accounts:renamed,onConfirm,onDone})));
    extract.mockResolvedValueOnce(syntheticStatementText);
    await selectFile(pdf());
    expect(saveButton()?.disabled).toBe(true);
    const button = (label: string) => [...el.querySelectorAll('button')].find(b => b.textContent === label);
    act(() => button('Use suggested account')!.click());
    expect(onConfirm).not.toHaveBeenCalled();
    act(() => saveButton()!.click());
    expect(el.querySelector('[aria-label="Statement import complete"]')).toBeNull();
    const result = applyStashAwayStatements(renamed, onConfirm.mock.calls[0][0]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    act(() => root.render(createElement(StashAwayStatementPreview,{accounts:result.accounts,onConfirm,onDone})));
    expect(el.textContent).toContain('1 portfolio added to your statement history');
    expect(el.textContent).toContain('nothing else to review');
    act(() => button('Done')!.click());
    expect(onDone).toHaveBeenCalledOnce();
  });

  it('rejects large files before extraction', async () => {
    await selectFile(new File([new Uint8Array(10*1024*1024+1)],'too-large.pdf'));
    expect(extract).not.toHaveBeenCalled();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('10 MB');
  });

  it('shows a safe error for unreadable files, not the error text', async () => {
    extract.mockRejectedValueOnce(new Error('private ledger fragment'));
    await selectFile(pdf());
    expect(el.querySelector('[role=alert]')?.textContent).toContain('could not read');
    expect(el.textContent).not.toContain('private ledger fragment');
  });

  it('never reuses stale results from a previously chosen file', async () => {
    let resolve!: (text: string) => void;
    extract.mockImplementationOnce(() => new Promise<string>(done => { resolve=done; }));
    await selectFile(pdf());
    extract.mockResolvedValueOnce('nothing');
    await selectFile(new File(['%PDF-1.5'],'other.pdf'));
    await act(async () => resolve(syntheticStatementText));
    expect(el.textContent).not.toContain('369.00');
    expect(el.querySelector('[role=alert]')?.textContent).toContain('No supported portfolio');
    expect(saveButton()).toBeUndefined();
  });

  it('keeps the monthly-only distinction and hides save when everything is invalid', async () => {
    extract.mockResolvedValueOnce(syntheticStatementText.replace('Reporting Currency: USD','Reporting Currency: SGD'));
    await selectFile(pdf());
    expect(el.textContent).toContain('Monthly report only. No daily estimate');
    expect(onConfirm).not.toHaveBeenCalled();
    extract.mockResolvedValueOnce(syntheticStatementText.replace('RM 369.00','RM 380.00'));
    await selectFile(pdf());
    expect(el.textContent).toContain('balances do not match');
    expect(saveButton()).toBeUndefined();
  });
});
