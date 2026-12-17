import { useState } from 'react';
import { formatMoney } from '../domain/enums';
import type { StashAwayMonthSummary } from '../domain/types';
import { reconcileStashAwayMonth, validStashAwayMonthSummary } from '../insights/stashawayMonthlyReport';

const displayMoney = (cents: number | null) => cents === null ? 'Not available' : formatMoney(cents / 100, 'MYR');
const monthLabel = (month: string) => new Intl.DateTimeFormat('en-MY', {
  month: 'long', year: 'numeric', timeZone: 'UTC',
}).format(new Date(`${month}-01T00:00:00Z`));

export function StashAwayMonthBreakdown({ report }: { report: StashAwayMonthSummary }) {
  const { changeMyrCents, unexplainedMyrCents } = reconcileStashAwayMonth(report);
  const rows = [
    ['Opening balance', report.openingMyrCents],
    ['Net cash flow (deposits less withdrawals)', report.netCashFlowMyrCents],
    ['Broker-reported return (includes dividends)', report.returnMyrCents],
    ['Fees charged (previous month)', report.feesMyrCents],
    ['Closing balance', report.closingMyrCents],
    ['Change in balance', changeMyrCents],
    ['Unexplained difference', unexplainedMyrCents],
  ] as const;
  return (
    <section className="small" aria-label="Monthly investment report">
      <h5 style={{ margin: '12px 0 4px' }}>Monthly investment report · {monthLabel(report.month)}</h5>
      <dl style={{ margin: 0 }}>
        {rows.map(([label, cents]) => <div key={label} style={{
          display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 8, padding: '3px 0',
        }}>
          <dt>{label}</dt><dd style={{ margin: 0, textAlign: 'right' }}>{displayMoney(cents)}</dd>
        </div>)}
      </dl>
      <p className="muted">
        Based on your broker statement, not live prices. Market and FX are not separated in this summary.
        {' '}Deposits and withdrawals are available only as a net figure.
      </p>
      {unexplainedMyrCents === null && <p>Some cash flow, return or fee data is missing or unclear. The difference cannot be verified.</p>}
      {unexplainedMyrCents !== null && unexplainedMyrCents !== 0 && <p>
        The statement rows do not fully explain this change. This difference is not classified as a return or a fee.
      </p>}
    </section>
  );
}

export function StashAwayMonthlyReports({ reports, onImport }: {
  reports?: readonly StashAwayMonthSummary[];
  onImport: () => void;
}) {
  const [month, setMonth] = useState('');
  const sorted = Array.isArray(reports) ? reports.filter(validStashAwayMonthSummary)
    .sort((a, b) => b.month.localeCompare(a.month)) : [];
  const active = sorted.find(report => report.month === month) ?? sorted[0];
  return (
    <details className="small" style={{ margin: '8px 0' }}>
      <summary>Monthly investment report</summary>
      {sorted.length > 1 && <label className="field">
        <span>Statement month</span>
        <select value={active.month} onChange={e => setMonth(e.target.value)}>
          {sorted.map(report => <option key={report.month} value={report.month}>{monthLabel(report.month)}</option>)}
        </select>
      </label>}
      {active ? <StashAwayMonthBreakdown report={active} /> : <p>
        Import a supported monthly statement to see the breakdown. You can re-import a statement saved before monthly reports were added.
      </p>}
      <button className="btn sm" type="button" onClick={onImport}>Import monthly statement</button>
    </details>
  );
}
