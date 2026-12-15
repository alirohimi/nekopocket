import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const themeSrc = readFileSync(resolve(__dirname, '../src/theme.css'), 'utf8');

describe('Card layout polish — shared patterns', () => {
  it('defines a page stack gap so sibling cards never touch', () => {
    expect(themeSrc).toMatch(/\.page-stack \{[^}]*flex-direction: column[^}]*gap: 20px/);
    expect(themeSrc).toMatch(/\.stack-col \{[^}]*min-width: 0/);
  });

  it('defines one card-header pattern (title left, action right)', () => {
    expect(themeSrc).toMatch(/\.card-head \{[^}]*justify-content: space-between[^}]*flex-wrap: wrap/);
    expect(themeSrc).toMatch(/\.card-head h2 \{ margin: 0; \}/);
  });
});
