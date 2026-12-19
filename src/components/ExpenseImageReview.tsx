import { CURRENCIES } from '../domain/enums';
import type { Expense } from '../domain/types';
import { imageExpenseStatus, type ImageExpenseDraft } from '../ai/expenseImageBatch';

export function ExpenseImageReview({ rows, existing, onChange, onSave, onDiscard }: {
  rows: ImageExpenseDraft[];
  existing: Expense[];
  onChange: (rows: ImageExpenseDraft[]) => void;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const status = imageExpenseStatus(rows, existing);
  const count = status.filter((item, i) => rows[i].selected && item.expense).length;
  const field = (i: number, values: Partial<ImageExpenseDraft>) =>
    onChange(rows.map((row, j) => i === j ? { ...row, ...values } : row));
  return (
    <section className="card image-expense-review" aria-label="Review screenshot expenses">
      <h3>Review expenses</h3>
      <p>Only selected, complete expenses will be saved.</p>
      {rows.map((row, i) => (
        <fieldset key={i} className="image-expense-row">
          <legend>Expense {i + 1}</legend>
          <label className="image-expense-include">
            <input type="checkbox" checked={row.selected} onChange={e => field(i, { selected: e.target.checked })} /> Include
          </label>
          <label className="image-expense-wide">Merchant<input value={row.merchant} maxLength={100} onChange={e => field(i, { merchant: e.target.value })} /></label>
          <label>Amount<input inputMode="decimal" value={row.amount} onChange={e => field(i, { amount: e.target.value })} /></label>
          <label>Currency<select value={row.currency} onChange={e => field(i, { currency: e.target.value })}>
            <option value="">Choose</option>
            {CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
          </select></label>
          <label className="image-expense-wide">Date<input type="date" value={row.date} onChange={e => field(i, { date: e.target.value })} /></label>
          {status[i].issue && <p>{status[i].issue}</p>}
        </fieldset>
      ))}
      <div className="image-expense-buttons">
        <button type="button" className="btn ghost" onClick={onDiscard}>Discard</button>
        <button type="button" className="btn" disabled={!count} onClick={onSave}>{count ? `Save ${count} expense${count === 1 ? '' : 's'}` : 'Save expenses'}</button>
      </div>
    </section>
  );
}
