import { formatMoney } from '../domain/enums';
import { valuationLabel, type InvestmentValuation } from '../insights/portfolioStatementValue';

export function ValuationDetails({ valuation, currency }: {
  valuation: InvestmentValuation | null;
  currency: string;
}) {
  const accounts = valuation?.accounts.filter(row => !row.account.isSubView) ?? [];
  if (!accounts.length) return null;
  return (
    <details className="small" style={{ marginTop: 8 }}>
      <summary>Investment value sources</summary>
      <ul style={{ margin: '6px 0 0', paddingInlineStart: 18 }}>
        {accounts.map(row => (
          <li key={row.account.id}>
            {row.account.platformName}: <strong>{formatMoney(row.valueBase, currency)}</strong>
            <span className="muted"> · {valuationLabel(row.provenance)}</span>
            {!!row.contributionReconciliation?.pendingBase&&<span className="muted"> · {formatMoney(row.contributionReconciliation.pendingBase,currency)} unreconciled (estimated cash)</span>}
            {!!row.contributionReconciliation?.reviewBase&&<span className="muted"> · {formatMoney(row.contributionReconciliation.reviewBase,currency)} needs broker reconciliation</span>}
          </li>
        ))}
      </ul>
      <p className="muted" style={{ margin: '6px 0 0' }}>
        Market estimates may differ from the broker because of pricing times, FX rates, fees, or transactions not yet recorded here.
      </p>
    </details>
  );
}
