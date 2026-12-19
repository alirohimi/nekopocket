import { describe, expect, it } from 'vitest';
import { batchExpenseImage, parseImageExpenseBatch, payableImageExpenses } from '../src/ai/expenseImageBatch';

const image = 'data:image/jpeg;base64,AAAA';
const tx = { kind: 'expense', merchant: 'Demo Cafe', amount: 7.6, currency: 'MYR', date: '2026-12-18' };

describe('expenses from chat screenshots', () => {
  it('ties “All” to the immediately preceding screenshot and expense prompt', () => {
    const history = [{ role: 'user', image, text: 'What is here?' }, { role: 'coach', text: 'Which transaction would you like me to log?' }];
    expect(batchExpenseImage('All', undefined, history)).toBe(image);
    expect(batchExpenseImage('All', undefined, [...history, { role: 'user', text: 'What are my holdings?' }])).toBeUndefined();
    expect(batchExpenseImage('All', undefined, [history[0], { role: 'coach', text: 'Here is your portfolio' }])).toBeUndefined();
    expect(batchExpenseImage('Log expenses in this screenshot', image, [])).toBe(image);
    expect(batchExpenseImage('How is my portfolio?', image, [])).toBeUndefined();
  });

  it('keeps incomplete expenses reviewable, skips transfers, and fails closed for an invalid payload', () => {
    const { rows, skipped } = parseImageExpenseBatch(JSON.stringify({ rows: [
      tx, { ...tx, kind: 'transfer' }, { ...tx, merchant: null, date: '2026-02-30' },
    ] }));
    expect(rows).toHaveLength(2);
    expect(skipped).toBe(1);
    expect(rows[1]).toMatchObject({ merchant: '', date: '', selected: false });
    expect(() => parseImageExpenseBatch('No reliable data')).toThrow();
  });

  it('accepts only valid selected expenses and drops existing or internal duplicates', () => {
    const { rows } = parseImageExpenseBatch(JSON.stringify({ rows: [tx, tx, { ...tx, merchant: 'Bus', amount: 9 }] }));
    const existing = [{ merchant: ' DEMO cafe ', originalAmount: 7.6, originalCurrency: 'MYR', timestamp: new Date(2026, 11, 18, 12).getTime() }];
    expect(payableImageExpenses(rows, []).map(x => x.merchant)).toEqual(['Demo Cafe', 'Bus']);
    expect(payableImageExpenses(rows, existing).map(x => x.merchant)).toEqual(['Bus']);
    expect(payableImageExpenses([{ ...rows[0], amount: '7abc' }], [])).toEqual([]);
  });
});
