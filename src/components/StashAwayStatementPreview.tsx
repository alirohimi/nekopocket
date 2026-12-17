import { useEffect, useRef, useState } from 'react';
import { discoverStashAwayStatementPreviews, type DiscoveredStatement } from '../insights/stashawayStatement';
import { formatMoney } from '../domain/enums';
import type { InvestmentAccount, StashAwayStatementRecord } from '../domain/types';
import { applyStashAwayStatement } from '../insights/stashawayStatementSave';
import { StashAwayMonthBreakdown } from './StashAwayMonthlyReports';
import { StashAwayDailyEstimate } from './StashAwayDailyEstimate';

const maxBytes = 10 * 1024 * 1024;
const maxPages = 40;

const saveError = {
  'invalid-account': 'Choose an investment account first.',
  'same-or-older': 'This statement or month is already saved, or is outside the retained report history.',
  'different-portfolio': 'This account is linked to a different statement portfolio.',
  'invalid-statement': 'This statement cannot be saved.',
} as const;

export function StashAwayStatementPreview({ accounts, onConfirm }: {
  accounts: readonly InvestmentAccount[];
  onConfirm: (id: string, statement: StashAwayStatementRecord) => void;
}) {
  const [results, setResults] = useState<DiscoveredStatement[]>([]);
  const [portfolio, setPortfolio] = useState('');
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [accountId, setAccountId] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const revision = useRef(0);

  useEffect(() => () => { revision.current++; }, []);

  function resetPreview() {
    revision.current++;
    setReading(false);
    setError('');
    setResults([]);
    setAccountId('');
    setPortfolio('');
  }

  async function readStatement(file: File | null) {
    resetPreview();
    if (!file) return;
    const current = revision.current;
    if (file.size > maxBytes || file.size === 0 || !/\.pdf$/i.test(file.name)) {
      setError('Choose a PDF statement no larger than 10 MB.');
      return;
    }
    setReading(true);
    try {
      // The document stays in memory on the user's device. Only reconciled,
      // structured candidates are retained for review, never raw PDF text.
      const { extractPdfText } = await import('../services/pdf');
      const text = await extractPdfText(file, undefined, { maxPages, maxCharacters: 500_000 });
      if (current !== revision.current) return;
      const matches = discoverStashAwayStatementPreviews(text);
      if (!matches.length) {
        setError('No supported USD investment portfolio could be reconciled in this statement. Check that this is a StashAway Malaysia monthly statement.');
        return;
      }
      setResults(matches);
      if (matches.length===1) setPortfolio(matches[0].portfolioName);
    } catch {
      if (current === revision.current) {
        setError('OmniFlow could not read this PDF. Use an unlocked, text-based monthly statement, up to 40 pages.');
      }
    } finally {
      if (current === revision.current) setReading(false);
    }
  }

  const review = results.find(row => row.portfolioName === portfolio);
  const candidates = accounts.filter(a => a.accountType === 'robo');
  const selected = candidates.find(a => a.id === accountId);
  const record: StashAwayStatementRecord | null = review ? {
    portfolioName: review.portfolioName, anchor: review.anchor, statementUsdMyr: review.statementUsdMyr,
    monthSummary: review.monthSummary,
  } : null;
  const confirmation = selected && record ? applyStashAwayStatement(accounts, selected.id, record) : null;
  const alreadySaved = selected?.stashAwayStatement;

  return (
    <section className="subpanel" aria-label="StashAway statement preview" style={{ marginBottom: 12 }}>
      <h4 style={{ margin: '0 0 6px' }}>Preview a StashAway statement</h4>
      <p className="muted small" style={{ marginTop: 0 }}>
        Select your StashAway Malaysia monthly PDF. OmniFlow finds supported USD investment portfolios on this device.
        A confirmed statement does not overwrite your existing account balance. Supported statements also add a monthly report to Portfolio.
      </p>
      <label className="field">
        <span>Monthly statement PDF</span>
        <input ref={fileInput} type="file" accept=".pdf,application/pdf" onChange={e => {
          void readStatement(e.currentTarget.files?.[0] ?? null);
        }} />
      </label>
      {reading && <p className="small" role="status">Reading PDF…</p>}
      {error && <p className="small" role="alert">{error}</p>}
      {!review && !results.length && candidates.some(a => a.stashAwayStatement) && (
        <ul className="small" aria-label="Saved statement balances">
          {candidates.flatMap(a => a.stashAwayStatement ? [
            <li key={a.id}>
              {a.platformName}: {formatMoney(a.stashAwayStatement.anchor.verifiedMyr, 'MYR')} as of {a.stashAwayStatement.anchor.asOf}
              <StashAwayDailyEstimate anchor={a.stashAwayStatement.anchor} />
            </li>,
          ] : [])}
        </ul>
      )}
      {results.length > 1 && <label className="field">
        <span>Portfolio found in this PDF</span>
        <select value={portfolio} onChange={e => {
          setPortfolio(e.currentTarget.value);
          setAccountId('');
        }}>
          <option value="">Choose a portfolio from the statement</option>
          {results.map(r => <option key={r.portfolioName} value={r.portfolioName}>{r.portfolioName}</option>)}
        </select>
      </label>}
      {review && (
        <div aria-live="polite" className="small" style={{ marginTop: 12 }}>
          <p>Portfolio found: <strong>{review.portfolioName}</strong></p>
          <strong>Statement balance: {formatMoney(review.anchor.verifiedMyr, 'MYR')}</strong>
          <p>As of {review.anchor.asOf} · 1 USD = {review.statementUsdMyr} MYR</p>
          {!!review.anchor.holdings.length && <ul aria-label="Statement holdings">
            {review.anchor.holdings.map(h => <li key={h.securityId}>{h.securityId}: {h.units} units</li>)}
          </ul>}
          {review.anchor.cash.map(c => <p key={c.currency}>Cash: {formatMoney(c.amount, c.currency)}</p>)}
          {review.monthSummary ? <StashAwayMonthBreakdown report={review.monthSummary} /> :
            <p className="muted">This layout supports a statement balance, but does not provide a verified monthly breakdown.</p>}
          <p className="muted">No balances were changed. This is not a daily estimate.</p>
          {candidates.length ? (
            <label className="field">
              <span>Save this statement to</span>
              <select value={selected?.id ?? ''} onChange={e => setAccountId(e.currentTarget.value)}>
                <option value="">Choose the matching OmniFlow account</option>
                {candidates.map(a => <option key={a.id} value={a.id}>{a.platformName}</option>)}
              </select>
            </label>
          ) : <p>Add a robo-investment account in OmniFlow before saving a statement.</p>}
          {alreadySaved && (
            <p>Current saved statement: {alreadySaved.anchor.asOf} · {formatMoney(alreadySaved.anchor.verifiedMyr, 'MYR')}</p>
          )}
          {confirmation && !confirmation.ok && <p>{saveError[confirmation.reason]}</p>}
          <button className="btn sm" type="button" disabled={!confirmation?.ok} onClick={() => {
            if (confirmation?.ok && selected && record) {
              onConfirm(selected.id, record);
              resetPreview();
              if (fileInput.current) fileInput.current.value = '';
            }
          }}>Confirm and save statement</button>
        </div>
      )}
    </section>
  );
}
