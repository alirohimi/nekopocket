import { formatMoney } from '../domain/enums';
import type { CheckupState, MonthlyCheckupRow } from '../insights/monthlyCheckup';
import './monthly-checkup.css';

const labels: Record<CheckupState, string> = {
  review: 'Needs review', statement: 'Statement-backed', estimate: 'Estimated', manual: 'Manual',
};
const sources = {
  'broker-statement': 'Broker statement', 'market-estimate': 'Market estimate',
  manual: 'Manual balance', tracked: 'Tracked value',
};
const states: CheckupState[] = ['review', 'statement', 'estimate', 'manual'];

export function MonthlyCheckup({ rows, base, onReviewAccounts }: {
  rows: readonly MonthlyCheckupRow[]; base: string; onReviewAccounts: () => void;
}) {
  return (
    <section className="card monthly-checkup" aria-label="Portfolio monthly checkup">
      <header className="checkup-header">
        <div>
          <h2>Monthly Checkup</h2>
          <p className="muted">See where each balance comes from, how recent it is, and what to check next.</p>
        </div>
        {!!rows.length && <button type="button" className="btn ghost sm" onClick={onReviewAccounts}>View accounts</button>}
      </header>
      {!rows.length ? <p className="empty">Add an investment account to check its balance source here.</p> : <>
        <ul className="checkup-summary" role="list" aria-label="Account status summary">
          {states.map(state => (
            <li key={state} className={`checkup-tag checkup-tag-${state}`}>
              <strong>{rows.filter(row => row.state === state).length}</strong> {labels[state]}
            </li>
          ))}
        </ul>
        <ul className="checkup-accounts" role="list" aria-label="Investment accounts and their balance sources">
          {rows.map(row => (
            <li key={row.id} className={`subpanel checkup-account checkup-account-${row.state}`}>
              <div className="checkup-account-head">
                <h3>{row.name}</h3>
                <span className={`checkup-tag checkup-tag-${row.state}`}>{labels[row.state]}</span>
              </div>
              <div className="checkup-account-value">
                <strong>{row.valueBase === null ? 'Balance unavailable' : formatMoney(row.valueBase, base)}</strong>
                <span className="muted">
                  {row.source ? sources[row.source] : 'No valuation source'}
                  {' · '}{row.asOf ? <time dateTime={row.asOf}>{row.asOf}</time> : 'Date unavailable'}
                </span>
              </div>
              <p className="muted">{row.explanation}</p>
              {row.isSubView && <p className="muted small">Excluded from portfolio totals.</p>}
            </li>
          ))}
        </ul>
        <p className="muted small checkup-footer">These are the same values used in Portfolio. Checking them here does not change any balance.</p>
      </>}
    </section>
  );
}
