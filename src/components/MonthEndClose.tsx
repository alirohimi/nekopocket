import { useState } from 'react';
import { formatMoney } from '../domain/enums';
import type { InvestmentAccount, MonthCloseDraft, MonthCloseIssue, SavedMonthClose } from '../domain/types';
import { buildMonthClose, monthCloseOptions } from '../insights/monthEndClose';

const guidance: Record<MonthCloseIssue,string> = {
  'balance-only': 'A statement balance is saved for this month, but no monthly breakdown could be read. It is not included in this report.',
  'missing-statement': 'Import a statement for this month.',
  'conflicting-statements': 'More than one summary was found. Check the original statement.',
  'opening-gap': 'The opening balance does not match the previous month’s closing balance. Check both statements.',
  'missing-breakdown': 'The statement did not report a complete breakdown. Unknown amounts are not counted as zero.',
  'unexplained-difference': 'Deposits, investment return and fees do not account for the full change. Check the original statement.',
};
const money = (cents: number | null) => cents == null ? 'Not reported' : formatMoney(cents / 100, 'MYR');

export function MonthEndClose({accounts,reports,onImport,onConfirm,now=Date.now()}: {
  accounts: readonly InvestmentAccount[]; reports: readonly SavedMonthClose[];
  onImport: () => void; onConfirm: (draft: MonthCloseDraft, acknowledge: boolean) => void; now?: number;
}) {
  const options=monthCloseOptions(accounts,now,reports);
  const [selected,setSelected]=useState('');
  const [approvedDraft,setApprovedDraft]=useState('');
  const month=options.includes(selected) ? selected : options[0];
  const draft=buildMonthClose(accounts,month);
  const key=JSON.stringify(draft);
  const saved=reports.find(r=>r.month===month);
  const unchanged=!!saved && JSON.stringify(saved.rows)===JSON.stringify(draft.rows);
  const exceptions=draft.rows.filter(r=>r.issues.length>0);
  const reported=draft.rows.filter(r=>r.statement);
  const acknowledge=approvedDraft===key;
  const showSavedOnly=!!saved && !draft.rows.length;
  const reviewRows=showSavedOnly ? saved.rows : reported;
  return (
    <section className="card monthly-checkup" aria-label="Month-end close">
      <header className="checkup-header">
        <div><h2>Statement history</h2><p className="muted">See what changed in the statements you imported. No review is required.</p></div>
        <button type="button" className="btn sm" onClick={onImport}>Import statement</button>
      </header>
      <label className="field"><span>Statement month</span>
        <select value={month} onChange={e=>{setSelected(e.currentTarget.value);setApprovedDraft('');}}>
          {options.map(option=><option key={option} value={option}>{option}</option>)}
        </select>
      </label>
      {exceptions.some(r => r.issues.includes('missing-statement')) && (
        <p className="small">A statement is missing for {month}.{' '}
          <button className="btn ghost sm" type="button" onClick={onImport}>Add missing statement</button>
        </p>
      )}
      {!!exceptions.length && <details className="subpanel">
        <summary>What couldn’t be verified ({exceptions.length})</summary>
        <ul className="checkup-accounts" aria-label="Statement details that could not be verified">{exceptions.map(r =>
          <li key={r.accountId}><strong>{r.name}</strong>
            <ul>{r.issues.map(issue => <li key={issue}>{guidance[issue]}
              {issue === 'unexplained-difference' && <> Difference: {money(r.unexplainedMyrCents)}.</>}
            </li>)}</ul>
          </li>)}</ul>
      </details>}
      <h3>Why did my balance change?</h3>
      {reviewRows.length===0 && <p className="muted">No readable statement summary for this month yet. Market estimates are not used here.</p>}
      {reviewRows.map(r=>r.statement && <details className="subpanel" key={r.accountId} style={{marginBlock:8}}>
        <summary><strong>{r.name}</strong> · {money(r.changeMyrCents)} change</summary>
        <dl><dt>Opening balance</dt><dd>{money(r.statement.openingMyrCents)}</dd>
          <dt>Net deposits and withdrawals</dt><dd>{money(r.statement.netCashFlowMyrCents)}</dd>
          <dt>Investment return reported by StashAway (may include FX)</dt><dd>{money(r.statement.returnMyrCents)}</dd>
          <dt>Fees</dt><dd>{money(r.statement.feesMyrCents)}</dd>
          <dt>Closing balance</dt><dd>{money(r.statement.closingMyrCents)}</dd></dl>
        <p className="small muted">Source: StashAway Malaysia monthly statement · {r.statement.month}. This is not a live valuation.</p>
      </details>)}
      {saved && <p role="status" className="small">{unchanged || showSavedOnly
        ? (saved.reviewedWithExceptions ? 'Reviewed report saved with exceptions.' : 'Reviewed report saved.')
        : 'A saved report exists. Check the updated statement data before replacing that report.'}</p>}
      {!unchanged && !!reported.length && <details>
        <summary>Keep a separate copy of this report (optional)</summary>
        {!!exceptions.length && <label className="row" style={{gap:8,marginBlock:10}}>
          <input type="checkbox" checked={acknowledge} onChange={e=>setApprovedDraft(e.currentTarget.checked ? key : '')} />
          I reviewed the exceptions and want to save the report as-is.
        </label>}
        <button type="button" className="btn sm" disabled={!!exceptions.length && !acknowledge}
          onClick={()=>onConfirm(draft,acknowledge)}>Save a copy</button>
      </details>}
      <p className="muted small">Saving a report does not change account balances, make trades or send your PDF anywhere.</p>
    </section>
  );
}
