import { useState } from 'react';
import { StashAwayMonthBreakdown } from '../components/StashAwayMonthlyReports';
import type { StashAwayMonthSummary } from '../domain/types';

const samples: readonly (StashAwayMonthSummary & { label: string })[] = [
  { label: 'November 2026', month: '2026-11', openingMyrCents: 1_310_000, closingMyrCents: 1_335_000,
    netCashFlowMyrCents: 50_000, returnMyrCents: -21_000, feesMyrCents: -1_500 },
  { label: 'October 2026', month: '2026-10', openingMyrCents: 1_200_000, closingMyrCents: 1_310_000,
    netCashFlowMyrCents: 80_000, returnMyrCents: 32_000, feesMyrCents: -2_000 },
];

export function PublicReportDemo() {
  const [month, setMonth] = useState(samples[0].month);
  const active = samples.find(sample => sample.month === month) ?? samples[0];
  return (
    <main className="report-demo">
      <header className="report-demo-top">
        <span className="report-demo-brand"><span className="report-demo-icon" aria-hidden="true"><img src={`${import.meta.env.BASE_URL}nekopocket-mark.svg`} width="28" height="28" alt="" /></span> NekoPocket</span>
        <a href={import.meta.env.BASE_URL} className="btn ghost sm">Open NekoPocket</a>
      </header>
      <div className="report-demo-intro">
        <span className="report-demo-pill">Synthetic data</span>
        <h1>Why did my balance change?</h1>
        <p>Try a sample StashAway monthly report. See what moved, and what the statement can’t explain.</p>
        <p className="muted small">No account, upload, or changes to your portfolio.</p>
      </div>
      <div className="report-demo-card">
        <label className="field">
          <span>Statement month</span>
          <select value={active.month} onChange={e => setMonth(e.currentTarget.value)}>
            {samples.map(sample => <option key={sample.month} value={sample.month}>{sample.label}</option>)}
          </select>
        </label>
        <div className="report-demo-rows" aria-live="polite"><StashAwayMonthBreakdown report={active} /></div>
      </div>
      <p className="muted small report-demo-footer">Illustrative amounts in MYR. This is not a live quote or investment advice.</p>
    </main>
  );
}
