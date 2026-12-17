import { useEffect, useRef, useState, type FormEvent } from 'react';
import { parseStashAwayMonthlyStatement } from '../insights/stashawayStatement';
import { formatMoney } from '../domain/enums';
import type { InvestmentAccount, StashAwayStatementRecord } from '../domain/types';
import { applyStashAwayStatement } from '../insights/stashawayStatementSave';

const maxBytes = 10 * 1024 * 1024;
const maxPages = 40;
type Review = Extract<ReturnType<typeof parseStashAwayMonthlyStatement>, { ok: true }>;

const parseError = {
  'unsupported-layout': 'This layout is not supported. Use a text-based StashAway Malaysia monthly statement for a USD investment portfolio.',
  'ambiguous-portfolio': 'The portfolio name did not uniquely match a supported USD portfolio. Check the exact name in the statement.',
  unreconciled: 'The holdings, cash and statement totals do not agree. Nothing was changed.',
} as const;

const saveError = {
  'invalid-account': 'Choose an investment account first.',
  'same-or-older': 'This account already has a statement with this date or a newer date.',
  'different-portfolio': 'This account is linked to a different statement portfolio.',
  'invalid-statement': 'This statement cannot be saved.',
} as const;

export function StashAwayStatementPreview({ accounts, onConfirm }: {
  accounts: readonly InvestmentAccount[];
  onConfirm: (id: string, statement: StashAwayStatementRecord) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [portfolio, setPortfolio] = useState('');
  const [review, setReview] = useState<Review | null>(null);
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
    setReview(null);
    setAccountId('');
  }

  async function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || !portfolio.trim() || reading) return;
    resetPreview();
    const current = revision.current;
    if (file.size > maxBytes || file.size === 0 || !/\.pdf$/i.test(file.name)) {
      setError('Choose a PDF statement no larger than 10 MB.');
      return;
    }
    setReading(true);
    try {
      // This path intentionally calls extraction only, never importStatement's AI path.
      const { extractPdfText } = await import('../services/pdf');
      const text = await extractPdfText(file, undefined, { maxPages, maxCharacters: 500_000 });
      if (current !== revision.current) return;
      const result = parseStashAwayMonthlyStatement(text, portfolio);
      if (result.ok) setReview(result);
      else setError(parseError[result.reason]);
    } catch {
      if (current === revision.current) {
        setError('OmniFlow could not read this PDF. Use an unlocked, text-based monthly statement, up to 40 pages.');
      }
    } finally {
      if (current === revision.current) setReading(false);
    }
  }

  const candidates = accounts.filter(a => a.accountType === 'robo');
  const selected = candidates.find(a => a.id === accountId);
  const record: StashAwayStatementRecord | null = review && {
    portfolioName: portfolio, anchor: review.anchor, statementUsdMyr: review.statementUsdMyr,
  };
  const confirmation = selected && record ? applyStashAwayStatement(accounts, selected.id, record) : null;
  const alreadySaved = selected?.stashAwayStatement;

  return (
    <section className="subpanel" aria-label="StashAway statement preview" style={{ marginBottom: 12 }}>
      <h4 style={{ margin: '0 0 6px' }}>Preview a StashAway statement</h4>
      <p className="muted small" style={{ marginTop: 0 }}>
        For StashAway Malaysia USD investment portfolios. The PDF stays on this device.
        A confirmed statement is stored separately from your live estimate; it does not replace account balances.
      </p>
      <form onSubmit={preview}>
        <label className="field">
          <span>Monthly statement PDF</span>
          <input ref={fileInput} type="file" accept=".pdf,application/pdf" onChange={e => {
            setFile(e.currentTarget.files?.[0] ?? null);
            resetPreview();
          }} />
        </label>
        <label className="field">
          <span>Portfolio name exactly as shown on the statement</span>
          <input type="text" value={portfolio} maxLength={160} onChange={e => {
            setPortfolio(e.currentTarget.value);
            resetPreview();
          }} />
        </label>
        <button className="btn sm" type="submit" disabled={!file || !portfolio.trim() || reading}>
          {reading ? 'Reading PDF…' : 'Preview statement'}
        </button>
      </form>
      {error && <p className="small" role="alert">{error}</p>}
      {!review && candidates.some(a => a.stashAwayStatement) && (
        <ul className="small" aria-label="Saved statement balances">
          {candidates.flatMap(a => a.stashAwayStatement ? [
            <li key={a.id}>{a.platformName}: {formatMoney(a.stashAwayStatement.anchor.verifiedMyr, 'MYR')} as of {a.stashAwayStatement.anchor.asOf}</li>,
          ] : [])}
        </ul>
      )}
      {review && (
        <div aria-live="polite" className="small" style={{ marginTop: 12 }}>
          <strong>Statement balance: {formatMoney(review.anchor.verifiedMyr, 'MYR')}</strong>
          <p>As of {review.anchor.asOf} · 1 USD = {review.statementUsdMyr} MYR</p>
          {!!review.anchor.holdings.length && <ul aria-label="Statement holdings">
            {review.anchor.holdings.map(h => <li key={h.securityId}>{h.securityId}: {h.units} units</li>)}
          </ul>}
          {review.anchor.cash.map(c => <p key={c.currency}>Cash: {formatMoney(c.amount, c.currency)}</p>)}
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
              setFile(null);
              setPortfolio('');
              if (fileInput.current) fileInput.current.value = '';
            }
          }}>Confirm and save statement</button>
        </div>
      )}
    </section>
  );
}
