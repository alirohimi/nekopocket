import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const theme = readFileSync(new URL('../src/theme.css', import.meta.url), 'utf8');
const markup = readFileSync(new URL('../src/components/ExpenseImageReview.tsx', import.meta.url), 'utf8');
const rule = (selector: string) => {
  const i = theme.indexOf(selector + ' {');
  return i < 0 ? '' : theme.slice(i, theme.indexOf('}', i) + 1);
};

it('keeps the native checkmark compact inside a full-sized tap target', () => {
  expect(rule('.image-expense-row input[type="checkbox"]')).toMatch(/inline-size:\s*18px/);
  expect(rule('.image-expense-row input[type="checkbox"]')).toMatch(/min-block-size:\s*0/);
  expect(rule('.image-expense-row label.image-expense-include')).toMatch(/min-block-size:\s*44px/);
  expect(markup).toMatch(/<label className="image-expense-include">\s*<input type="checkbox"/);
});

it('keeps wide merchant and native date controls on their own rows', () => {
  expect(markup).toContain('className="image-expense-wide">Merchant');
  expect(markup).toContain('className="image-expense-wide">Date');
  expect(rule('.image-expense-row .image-expense-wide')).toMatch(/grid-column:\s*1 \/ -1/);
  expect(rule('.image-expense-row input[type="date"]')).toMatch(/min-inline-size:\s*0/);
  expect(rule('.image-expense-row input[type="date"]')).toMatch(/max-inline-size:\s*100%/);
});
