import { useEffect, useRef, useState } from 'react';
import { inspectStashAwayStatement, type DiscoveredStatement, type SkippedStatement, type StatementSkipReason } from '../insights/stashawayStatement';
import { formatMoney } from '../domain/enums';
import type { InvestmentAccount } from '../domain/types';
import { applyStashAwayStatement, applyStashAwayStatements, autoMatchStashAwayStatement, isStashAwayStatementAccount, suggestStashAwayStatementAccount, type StashAwayStatementPick } from '../insights/stashawayStatementSave';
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
  'missing-details': 'There is no matching portfolio details section that NekoPocket can read.',
  'unreconciled': 'The summary and detail balances do not match after allowing for statement rounding.',
};

export function StashAwayStatementPreview({ accounts, onConfirm, onDone }: {
  accounts: readonly InvestmentAccount[];
  onDone: () => void;
  onConfirm: (picks: readonly StashAwayStatementPick[]) => void;
}) {
  const [results, setResults] = useState<DiscoveredStatement[]>([]);
  const [skipped, setSkipped] = useState<SkippedStatement[]>([]);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [destinations, setDestinations] = useState<Record<string, string>>({});
  const [excluded, setExcluded] = useState<string[]>([]);
  const [receipt, setReceipt] = useState<{ before: readonly InvestmentAccount[]; expected: readonly InvestmentAccount[]; saved: number; skipped: number } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const revision = useRef(0);

  useEffect(() => () => { revision.current++; }, []);

  function resetPreview() {
    revision.current++;
    setReceipt(null);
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
        setError('NekoPocket could not read this PDF. Use an unlocked, text-based monthly statement, up to 40 pages.');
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
  const applied = receipt && receipt.expected.every(expected => {
    if (receipt.before.find(a => a.id === expected.id) === expected) return true;
    const actual = accounts.find(a => a.id === expected.id);
    return !!actual && JSON.stringify([
      actual.stashAwayStatement, actual.stashAwayMonthlyReports, actual.stashAwayReportPortfolioName,
    ]) === JSON.stringify([
      expected.stashAwayStatement, expected.stashAwayMonthlyReports, expected.stashAwayReportPortfolioName,
    ]);
  });

  if (receipt && applied) return (
    <section className="subpanel" aria-label="Statement import complete">
      <h4 role="status">{receipt.saved} {receipt.saved === 1 ? 'portfolio' : 'portfolios'} added to your statement history</h4>
      <p>{receipt.skipped ? `${receipt.skipped} not imported. Those accounts were not changed.` : 'You’re done. There’s nothing else to review.'}</p>
      <button className="btn sm" type="button" onClick={onDone}>Done</button>{' '}
      <button className="btn ghost sm" type="button" onClick={resetPreview}>Import another PDF</button>
    </section>
  );

  return (
    <section className="subpanel" aria-label="StashAway statement preview" style={{ marginBottom: 12 }}>
      <h4 style={{ margin: '0 0 6px' }}>Import a StashAway statement</h4>
      <p className="muted small" style={{ marginTop: 0 }}>
        Choose your StashAway Malaysia monthly PDF. NekoPocket matches your portfolios on this device and asks only when it needs your help.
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
          {results.map(row => <li key={row.portfolioName}><strong>{row.portfolioName}</strong>: {row.anchor.statementOnly ? 'Monthly report only.' : 'Ready to import.'}</li>)}
          {skipped.map(row => <li key={row.portfolioName}>
            <strong>{row.portfolioName}</strong>: Skipped. {skippedReason[row.reason]}
          </li>)}
        </ul>
        <p className="muted" style={{ margin: '6px 0 0' }}>These portfolios won’t change. If you have a corrected statement, you can try it instead.</p>
        <button type="button" className="btn ghost sm" onClick={() => {
          if (!fileInput.current) return;
          fileInput.current.value = '';
          fileInput.current.click();
        }}>Choose another PDF</button>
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
        <p className="small muted">Save your matched portfolios together. Your existing balances won’t be overwritten.</p>
        {results.map(row => {
          const name = row.portfolioName;
          const included = !excluded.includes(name);
          const accountId = destinations[name] ?? '';
          const accountOptions = candidates.filter(a => {
            const result = applyStashAwayStatement(accounts, a.id, row);
            return result.ok || result.reason === 'same-or-older' || a.id === accountId;
          });
          const mapped = accountId ? applyStashAwayStatement(accounts, accountId, row) : null;
          const duplicates = included && !!accountId && picks.filter(p => p.accountId === accountId).length > 1;
          const matched = candidates.find(a => a.id === accountId);
          const assigned = new Set(picks.filter(p => p.statement !== row).map(p => p.accountId));
          const suggestion = !accountId && suggestStashAwayStatementAccount(accounts, row, assigned);
          const suggested = suggestion ? candidates.find(a => a.id === suggestion) : undefined;
          const chooseAccount = <label className="field">
            <span>Account for {name}</span>
            <select aria-label={`Save ${name} to`} value={accountId} onChange={e => {
              const id = e.currentTarget.value;
              setDestinations(prev => ({ ...prev, [name]: id }));
            }}>
              <option value="">Choose an account</option>
              {accountOptions.map(a => <option key={a.id} value={a.id} disabled={assigned.has(a.id) && a.id !== accountId}>{a.platformName}</option>)}
            </select>
          </label>;
          return <section key={name} aria-label={`Portfolio: ${name}`} className="subpanel small" style={{ marginBlock: 10, overflowWrap: 'anywhere' }}>
            <strong>{name}</strong>
            <p>{formatMoney(row.anchor.verifiedMyr, 'MYR')} · {row.anchor.asOf}</p>
            {!included ? <p>Skipped. <button type="button" className="btn ghost sm" onClick={() => setExcluded(prev => prev.filter(n => n !== name))}>Include again</button></p> : <>
              {matched && !duplicates && (mapped?.ok || mapped?.reason === 'same-or-older') ? <>
                <p>{mapped.ok ? 'Matched to' : 'Already saved or older for'} <strong>{matched.platformName}</strong>.</p>
                <details><summary>Change or skip</summary>{chooseAccount}
                  <button type="button" className="btn ghost sm" onClick={() => setExcluded(prev => [...prev, name])}>Skip this portfolio</button>
                </details>
              </> : <>
                {suggested && <p>Suggested account: <strong>{suggested.platformName}</strong>{' '}
                  <button type="button" className="btn sm" onClick={() => setDestinations(prev => ({ ...prev, [name]: suggested.id }))}>Use suggested account</button>
                </p>}
                {accountOptions.length > 0 && (suggested
                  ? <details><summary>Choose a different account</summary>{chooseAccount}</details>
                  : chooseAccount)}
                {duplicates && <p role="alert">{saveError['duplicate-account']}</p>}
                {mapped && !mapped.ok && mapped.reason !== 'same-or-older' && <p>{saveError[mapped.reason]}</p>}
                {!accountOptions.length && <p>No matching account in NekoPocket. Skip this portfolio to save the others, or add its account in Portfolio and import again.</p>}
                <button type="button" className="btn ghost sm" onClick={() => setExcluded(prev => [...prev, name])}>Skip this portfolio</button>
              </>}
            </>}
            {!!(row.monthSummary || row.anchor.holdings.length || row.anchor.cash.length) && <details>
              <summary>Statement details</summary>
              {row.anchor.statementOnly && <p>Monthly report only. No daily estimate is available.</p>}
              {row.anchor.noDailyEstimate && <p>No daily estimate: the PDF doesn’t include daily yield or fund prices.</p>}
              {row.statementUsdMyr !== null && <p>1 USD = {row.statementUsdMyr} MYR</p>}
              {!!row.anchor.holdings.length && <ul aria-label="Statement holdings">
                {row.anchor.holdings.map(h => <li key={h.securityId}>{h.securityId}: {h.units} units</li>)}
              </ul>}
              {row.anchor.cash.map(c => <p key={c.currency}>Cash: {formatMoney(c.amount, c.currency)}</p>)}
              {row.monthSummary && <StashAwayMonthBreakdown report={row.monthSummary} />}
            </details>}
          </section>;
        })}
        {confirmation.ok && confirmation.unchanged > 0 && <p className="small" role="status">{confirmation.unchanged} already saved or older. No changes needed for those portfolios.</p>}
        {receipt && !applied && <p role="status">Waiting for the account update. If it didn’t save, check the matches and try again.</p>}
        {confirmation.ok && !confirmation.saved
          ? <button className="btn sm" type="button" onClick={onDone}>Done</button>
          : <button className="btn sm" type="button" disabled={!ready} onClick={() => {
            if (!confirmation.ok || !ready) return;
            setReceipt({ before: accounts, expected: confirmation.accounts, saved: confirmation.saved,
              skipped: excluded.length + skipped.length });
            onConfirm(picks);
          }}>Save {ready ? confirmation.saved : 'matched'} {ready && confirmation.saved === 1 ? 'portfolio' : 'portfolios'}</button>}
      </>}

    </section>
  );
}
