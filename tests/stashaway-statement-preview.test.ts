// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StashAwayStatementPreview } from '../src/components/StashAwayStatementPreview';
import { syntheticStatementText } from './fixtures/stashaway-statement';

const extract = vi.hoisted(() => vi.fn());
vi.mock('../src/services/pdf', () => ({ extractPdfText: extract }));
const onConfirm = vi.fn();
const accounts = [{ id: 'qa-test', platformName: 'Test Account', accountType: 'robo' as const,
  baseCurrencyValue: 100, lastUpdated: 100 }];
let root: Root;
let el: HTMLDivElement;
async function selectFile(file: File) {
  const input = el.querySelector<HTMLInputElement>('input[type=file]')!;
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
}
const pdf = () => new File(['%PDF-1.7'], 'synthetic.pdf', { type: 'application/pdf' });

describe('StashAway statement preview', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    extract.mockReset();
    onConfirm.mockReset();
    el = document.createElement('div');
    document.body.appendChild(el);
    root = createRoot(el);
    act(() => root.render(createElement(StashAwayStatementPreview, { accounts, onConfirm })));
  });
  afterEach(() => {
    act(() => root.unmount());
    el.remove();
    vi.unstubAllGlobals();
  });

  it('previews a selected portfolio without presenting it as a saved or live balance', async () => {
    extract.mockResolvedValueOnce(syntheticStatementText);
    await selectFile(pdf());
    expect(extract).toHaveBeenCalledTimes(1);
    expect(el.textContent).toMatch(/MYR\s*369\.00/);
    expect(el.textContent).toContain('2025-11-30');
    expect(el.textContent).toContain('ABCD');
    expect(el.textContent).toContain('No balances were changed');
    expect(el.textContent).toContain('Portfolio found: Team savings');
    expect(el.textContent).toContain('Monthly investment report');
    expect(el.textContent).toContain('Net cash flow');
    expect(el.textContent).toContain('Market and FX are not separated');
    expect(el.querySelector('input[type=text]')).toBeNull();
  });

  it('only confirms after selecting a destination and explicitly saving', async () => {
    extract.mockResolvedValueOnce(syntheticStatementText);
    await selectFile(pdf());
    const confirm = [...el.querySelectorAll('button')].find(b => b.textContent?.includes('Confirm and save'))!;
    expect(onConfirm).not.toHaveBeenCalled();
    expect(confirm.disabled).toBe(true);
    const select = el.querySelector('select')!;
    act(() => {
      select.value = 'qa-test';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(onConfirm).not.toHaveBeenCalled();
    act(() => confirm.click());
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith('qa-test', expect.objectContaining({
      portfolioName: 'Team savings', anchor: expect.objectContaining({ verifiedMyr: 369 }),
    }));
  });

  it('asks the user to pick from multiple detected portfolios without re-reading the PDF', async () => {
    const sample = syntheticStatementText;
    extract.mockResolvedValueOnce(sample
      .replace('Closing balance is based', 'Second investment RM 350.00 RM 20.00 -RM 0.50 -RM 0.50 RM 369.00\nClosing balance is based')
      .replace('TRANSACTIONS / NOV 2025', 'Second investment\n' +
        sample.slice(sample.indexOf('Reporting Currency: USD'), sample.indexOf('\n4\nTRANSACTIONS')) +
        '\nTRANSACTIONS / NOV 2025'));
    await selectFile(pdf());
    expect(el.textContent).not.toContain('369.00');
    const select = el.querySelector('select')!;
    expect([...select.options].map(o=>o.value)).toEqual(['','Team savings','Second investment']);
    act(() => {
      select.value = 'Second investment';
      select.dispatchEvent(new Event('change', { bubbles:true }));
    });
    expect(el.textContent).toContain('Portfolio found: Second investment');
    expect(extract).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('rejects large files before extraction', async () => {
    await selectFile(new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'too-large.pdf'));
    expect(extract).not.toHaveBeenCalled();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('10 MB');
  });

  it('shows a safe error for unreadable documents without leaking error text', async () => {
    extract.mockRejectedValueOnce(new Error('private ledger fragment'));
    await selectFile(pdf());
    expect(el.querySelector('[role=alert]')?.textContent).toContain('could not read');
    expect(el.textContent).not.toContain('private ledger fragment');
  });

  it('never displays a previous PDF result after a file change during extraction', async () => {
    let resolve!: (text: string) => void;
    extract.mockImplementationOnce(() => new Promise<string>(done => { resolve = done; }));
    await selectFile(pdf());
    extract.mockResolvedValueOnce('nothing');
    await selectFile(new File(['%PDF-1.5'], 'other.pdf'));
    await act(async () => resolve(syntheticStatementText));
    expect(el.textContent).not.toContain('369.00');
    expect(el.querySelector('[role=alert]')?.textContent).toContain('No supported portfolio');
  });
});

describe('explanations for skipped portfolios', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    extract.mockReset();
    onConfirm.mockReset();
    el = document.createElement('div');
    document.body.appendChild(el);
    root = createRoot(el);
    act(() => root.render(createElement(StashAwayStatementPreview, { accounts, onConfirm })));
  });
  afterEach(() => {
    act(() => root.unmount());
    el.remove();
    vi.unstubAllGlobals();
  });

  it('explains all detected rows without making an unsupported portfolio selectable or saving it', async () => {
    const { syntheticMixedStatementText } = await import('./fixtures/stashaway-statement');
    extract.mockResolvedValueOnce(syntheticMixedStatementText);
    await selectFile(pdf());
    const skipped = el.querySelector('[aria-label="Portfolios found in this PDF"]')!;
    expect(skipped?.textContent).toContain('Team savings');
    expect(skipped?.textContent).toMatch(/Sample MYR Cash.*Ready to review/);
    expect(skipped?.textContent).toMatch(/Sample Mismatched.*balances do not match/);
    expect(skipped?.textContent).toMatch(/Sample Cash Yield.*no matching portfolio summary/);
    expect(el.querySelectorAll('select')).toHaveLength(1);
    expect(onConfirm).not.toHaveBeenCalled();
    expect([...el.querySelector('select')!.options].map(o => o.value)).toEqual(['', 'Team savings', 'Sample MYR Cash']);
  });

  it('labels other reporting currencies as monthly report only and still requires confirmation', async () => {
    extract.mockResolvedValueOnce(syntheticStatementText.replace('Reporting Currency: USD', 'Reporting Currency: SGD'));
    await selectFile(pdf());
    expect(el.textContent).toContain('Reported closing balance');
    expect(el.textContent).toContain('will not update the current value or generate a daily estimate');
    expect([...el.querySelectorAll('button')].find(b => b.textContent?.includes('Confirm and save'))?.disabled).toBe(true);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('retains reasons when everything is skipped and clears them for the next file', async () => {
    extract.mockResolvedValueOnce(syntheticStatementText.replace('Reporting Currency: USD', 'Reporting Currency: MYR'));
    await selectFile(pdf());
    expect(el.textContent).toContain('The statement format or required investment fields are not supported');
    expect(el.querySelector('[role=alert]')?.textContent).toContain('No supported portfolio');
    expect([...el.querySelectorAll('button')].some(b=>b.textContent?.includes('Confirm and save'))).toBe(false);
    extract.mockResolvedValueOnce(syntheticStatementText);
    await selectFile(pdf());
    expect(el.textContent).not.toContain('The statement format or required investment fields are not supported');
  });
});
