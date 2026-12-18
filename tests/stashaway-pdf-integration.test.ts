import { describe, expect, it, vi } from 'vitest';
import { extractPdfText } from '../src/services/pdf';
import { inspectStashAwayStatement, parseStashAwayMonthlyStatement } from '../src/insights/stashawayStatement';
import { makeSyntheticStatementPdf, syntheticMixedStatementText } from './fixtures/stashaway-statement';

// Node's PDF.js uses its actual parsing worker in-process without Vite's browser wrapper.
vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker', () => ({ default: class {} }));

describe('StashAway real text-layer PDF extraction', () => {
  it('extracts and reconciles the generated statement without mocking PDF.js', async () => {
    const text = await extractPdfText(makeSyntheticStatementPdf(), undefined, { maxPages: 2, maxCharacters: 5_000 });
    expect(parseStashAwayMonthlyStatement(text, 'Team savings')).toMatchObject({
      ok: true, anchor: { asOf: '2025-11-30', verifiedMyr: 369, cash: [{ amount: 10, currency: 'USD' }] },
    });
  });

  it('reads both USD and MYR records from one text-layer PDF', async () => {
    const text = await extractPdfText(makeSyntheticStatementPdf(syntheticMixedStatementText), undefined, { maxPages: 2, maxCharacters: 10_000 });
    expect(inspectStashAwayStatement(text).ready.map(p => [p.portfolioName, p.anchor.verifiedMyr])).toEqual([
      ['Team savings', 369], ['Sample MYR Cash', 1],
    ]);
  });

  it('enforces the page budget and allows a fresh import afterward', async () => {
    await expect(extractPdfText(makeSyntheticStatementPdf(), undefined, { maxPages: 1, maxCharacters: 5_000 }))
      .rejects.toThrow('PDF page limit exceeded');
    await expect(extractPdfText(makeSyntheticStatementPdf(), undefined, { maxPages: 2, maxCharacters: 40 }))
      .rejects.toThrow('PDF text limit exceeded');
    await expect(extractPdfText(makeSyntheticStatementPdf(), undefined, { maxPages: 2, maxCharacters: 5_000 }))
      .resolves.toContain('Reporting Currency: MYR');
  });
});
