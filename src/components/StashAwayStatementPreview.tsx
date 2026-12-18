import { useEffect, useRef, useState } from 'react';
import { inspectStashAwayStatement, type DiscoveredStatement, type SkippedStatement, type StatementSkipReason } from '../insights/stashawayStatement';
import { formatMoney } from '../domain/enums';
import type { InvestmentAccount } from '../domain/types';
import { applyStashAwayStatement, applyStashAwayStatements, autoMatchStashAwayStatement, isStashAwayStatementAccount, type StashAwayStatementPick } from '../insights/stashawayStatementSave';
import { StashAwayMonthBreakdown } from './StashAwayMonthlyReports';
import { StashAwayDailyEstimate } from './StashAwayDailyEstimate';

const maxBytes = 10 * 1024 * 1024;
const maxPages = 40;

const saveError = {
  'invalid-account': 'Choose a matching account first.',
  'duplicate-account': 'Choose a different account. Each account can receive only one portfolio from this PDF.',
  'same-or-older': 'This statement or month is already saved, or is outside the retained report history.',
  'different-portfolio': 'This account is linked to a different statement portfolio.',
  'invalid-statement': 'This statement cannot be saved.',
  'conflicting-report': 'This PDF differs from a saved report for the same month. Check both statements; the saved report has not changed.',
} as const;

const skippedReason: Record<StatementSkipReason, string> = {
  'unsupported-currency': 'This reporting currency is not supported. This importer reads MYR and USD details.',
  'unsupported-layout': 'The statement format or required investment fields are not supported.',
  'ambiguous-portfolio': 'The portfolio could not be matched unambiguously between the statement tables.',
  'missing-summary': 'There is no matching portfolio summary with the required MYR balance columns.',
  'missing-details': 'There is no matching portfolio details section that OmniFlow can read.',
  'unreconciled': 'The summary and detail balances do not match after allowing for statement rounding.',
};

export function StashAwayStatementPreview({ accounts, onConfirm }: {
  accounts: readonly InvestmentAccount[];
  onConfirm: (picks: readonly StashAwayStatementPick[]) => void;
}) {
  const [results, setResults] = useState<DiscoveredStatement[]>([]);
  const [skipped, setSkipped] = useState<SkippedStatement[]>([]);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [destinations, setDestinations] = useState<Record<string, string>>({});
  const [excluded, setExcluded] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const revision = useRef(0);

  useEffect(() => () => { revision.current++; }, []);

  function resetPreview() {
    revision.current++;
    setReading(false);
    setError('');
    setResults([]);
    setSkipped([]);
    setDestinations({});
    setExcluded([]);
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
      // Keep only structured previews and skip reasons in this dialog.
      // Raw PDF text is never persisted or sent to a service.
      const { extractPdfText } = await import('../services/pdf');
      const text = await extractPdfText(file, undefined, { maxPages, maxCharacters: 500_000 });
      if (current !== revision.current) return;
      const { ready: matches, skipped: skippedRows } = inspectStashAwayStatement(text);
      setSkipped(skippedRows);
      if (!matches.length) {
        setError('No supported portfolio could be reconciled in this statement. Check that this is a StashAway Malaysia monthly statement.');
        return;
      }
      setResults(matches);
      setDestinations(Object.fromEntries(matches.map(row => [row.portfolioName, autoMatchStashAwayStatement(accounts, row)])));
    } catch {
      if (current === revision.current) {
        setError('OmniFlow could not read this PDF. Use an unlocked, text-based monthly statement, up to 40 pages.');
      }
    } finally {
      if (current === revision.current) setReading(false);
    }
  }

  const candidates = accounts.filter(a => isStashAwayStatementAccount(a));
  const selected = results.filter(row => !excluded.includes(row.portfolioName));
  const picks = selected.map(statement => ({
    statement, accountId: destinations[statement.portfolioName] ?? '',
  }));
  const confirmation = applyStashAwayStatements(accounts, picks);
  const ready = confirmation.ok && confirmation.saved > 0;

  return (
    <section className="subpanel" aria-label="StashAway statement preview" style={{ marginBottom: 12 }}>
      <h4 style={{ margin: '0 0 6px' }}>Preview a StashAway statement</h4>
      <p className="muted small" style={{ marginTop: 0 }}>
        Select your StashAway Malaysia monthly PDF. OmniFlow reads portfolio summaries on this device, including cash and non-USD portfolios.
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
      {!!skipped.length && <section aria-label="Portfolios found in this PDF" className="small" style={{ margin: '12px 0' }}>
        <h5 style={{ margin: '0 0 4px' }}>Portfolios found in this PDF</h5>
        <ul style={{ margin: 0, paddingInlineStart: 20, overflowWrap: 'anywhere' }}>
          {results.map(row => <li key={row.portfolioName}><strong>{row.portfolioName}</strong>: {row.anchor.statementOnly ? 'Monthly report only.' : 'Ready to review.'}</li>)}
          {skipped.map(row => <li key={row.portfolioName}>
            <strong>{row.portfolioName}</strong>: Skipped. {skippedReason[row.reason]}
          </li>)}
        </ul>
        <p className="muted" style={{ margin: '6px 0 0' }}>Skipped portfolios are not saved or changed.</p>
      </section>}
      {!results.length && candidates.some(a => a.stashAwayStatement) && (
        <ul className="small" aria-label="Saved statement balances">
          {candidates.flatMap(a => a.stashAwayStatement ? [
            <li key={a.id}>
              {a.platformName}: {formatMoney(a.stashAwayStatement.anchor.verifiedMyr, 'MYR')} as of {a.stashAwayStatement.anchor.asOf}
              <StashAwayDailyEstimate anchor={a.stashAwayStatement.anchor} />
            </li>,
          ] : [])}
        </ul>
      )}
      {!!results.length && <>
        <p className="small muted">Match all portfolios in this PDF, then save them together. No balances were changed in this preview.</p>
        {results.map(row => {
          const name = row.portfolioName;
          const included = !excluded.includes(name);
          const accountId = destinations[name] ?? '';
          const accountOptions = candidates.filter(a => isStashAwayStatementAccount(a, row.anchor));
          const mapped = accountId ? applyStashAwayStatement(accounts, accountId, row) : null;
          const duplicates = included && !!accountId && picks.filter(p => p.accountId === accountId).length > 1;
          return <section key={name} aria-label={`Portfolio: ${name}`} className="subpanel small" style={{ marginBlock: 10, overflowWrap: 'anywhere' }}>
            <label style={{ display:'flex', gap:8, alignItems:'center' }}>
              <input type="checkbox" checked={included} aria-label={`Include ${name}`} onChange={e => {
                const checked = e.currentTarget.checked;
                setExcluded(prev => checked ? prev.filter(n => n !== name) : [...prev, name]);
              }} />
              <strong>{name}</strong>
            </label>
            <p>{row.anchor.statementOnly ? 'Reported closing balance:' : 'Statement balance:'} <strong>{formatMoney(row.anchor.verifiedMyr, 'MYR')}</strong> · {row.anchor.asOf}</p>
            {row.anchor.statementOnly && <p className="muted">Monthly report only. This portfolio will not update the current value or generate a daily estimate.</p>}
            {row.anchor.noDailyEstimate && <p className="muted">This cash statement does not include daily yield or fund prices.</p>}
            <label className="field">
              <span>Save this statement to</span>
              <select aria-label={`Save ${name} to`} value={accountId} disabled={!included} onChange={e => {
                const id = e.currentTarget.value;
                setDestinations(prev => ({ ...prev, [name]: id }));
              }}>
                <option value="">Choose the matching OmniFlow account</option>
                {accountOptions.map(a => <option key={a.id} value={a.id}>{a.platformName}</option>)}
              </select>
            </label>
            {included && !accountOptions.length && <p>Add a matching investment or cash account before saving this portfolio, or uncheck it to skip.</p>}
            {duplicates && <p role="alert">{saveError['duplicate-account']}</p>}
            {included && mapped && !mapped.ok && <p>{saveError[mapped.reason]}</p>}
            {!!(row.monthSummary || row.anchor.holdings.length || row.anchor.cash.length) && <details>
              <summary>Statement details</summary>
              {row.statementUsdMyr !== null && <p>1 USD = {row.statementUsdMyr} MYR</p>}
              {!!row.anchor.holdings.length && <ul aria-label="Statement holdings">
                {row.anchor.holdings.map(h => <li key={h.securityId}>{h.securityId}: {h.units} units</li>)}
              </ul>}
              {row.anchor.cash.map(c => <p key={c.currency}>Cash: {formatMoney(c.amount, c.currency)}</p>)}
              {row.monthSummary && <StashAwayMonthBreakdown report={row.monthSummary} />}
            </details>}
          </section>;
        })}
        {confirmation.ok && confirmation.unchanged > 0 && <p className="small" role="status">{confirmation.unchanged} already saved or older; unchanged.</p>}
        <button className="btn sm" type="button" disabled={!ready} onClick={() => {
          if (!ready) return;
          onConfirm(picks);
          resetPreview();
          if (fileInput.current) fileInput.current.value = '';
        }}>Save selected portfolios{ready ? ` (${confirmation.saved})` : ''}</button>
      </>}

    </section>
  );
}
