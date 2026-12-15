import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const themeSrc = readFileSync(resolve(__dirname, '../src/theme.css'), 'utf8');
const dashSrc = readFileSync(resolve(__dirname, '../src/views/DashboardView.tsx'), 'utf8');
const expSrc = readFileSync(resolve(__dirname, '../src/views/ExpensesView.tsx'), 'utf8');
const invSrc = readFileSync(resolve(__dirname, '../src/views/InvestmentsView.tsx'), 'utf8');
const appSrc = readFileSync(resolve(__dirname, '../src/App.tsx'), 'utf8');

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

describe('Card layout polish — Home', () => {
  it('gives Spent this month a sub-line, with an honest empty case', () => {
    expect(dashSrc).toMatch(/Spent this month[\s\S]{0,400}kpi-card-sub/);
    expect(dashSrc).toContain('No spending in the last 30 days');
  });

  it('puts the Monthly income title inside its card, not floating above it', () => {
    expect(dashSrc).not.toContain('<h2 className="section-title">Monthly income</h2>');
    expect(dashSrc).toMatch(/className="card-head"[^>]*>\s*<h2>Monthly income<\/h2>/);
  });

  it('lists savings goals on Home instead of an empty title-only card', () => {
    expect(dashSrc).toContain('home-goal');
    expect(dashSrc).toMatch(/Math\.min\(100, Math\.round\(/);
  });

  it('uses the shared column stack and card-head patterns', () => {
    expect(dashSrc).not.toContain("style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}");
    expect(dashSrc.match(/stack-col/g)?.length).toBeGreaterThanOrEqual(2);
    expect(dashSrc.match(/card-head/g)?.length).toBeGreaterThanOrEqual(4);
  });
});

describe('Card layout polish — Activity', () => {
  it('separates the capture and breakdown cards with the stack gap', () => {
    expect(expSrc).toContain('page-stack');
    expect(expSrc).toContain('className="card activity-capture"');
    expect(themeSrc).toMatch(/\.activity-capture \{[^}]*max-width: 760px/);
  });
});
describe('Card layout polish — Portfolio controls', () => {
  it('renders the tools picker at nav size, not form-field size', () => {
    expect(invSrc).toContain('size="nav"');
    expect(themeSrc).toMatch(/\.tsel-nav \{[^}]*width: 210px/);
    expect(themeSrc).toMatch(/\.tsel-nav \.tsel-trigger \{[^}]*min-height: 36px/);
    expect(themeSrc).toMatch(/\.tsel-nav \.tsel-trigger \{[^}]*min-height: 44px/); // coarse-pointer rule
  });

  it('merges the control rows into one wrapping bar and keeps the overview gate', () => {
    expect(invSrc).toContain('portfolio-controls');
    expect(themeSrc).toMatch(/\.portfolio-controls \{[^}]*flex-wrap: wrap/);
    expect(invSrc).not.toContain('className="page-controls"');
    expect(invSrc).toContain("const overview = section === 'overview' && hasAccounts;");
    expect(invSrc).toContain('aria-label="Portfolio tools"');
  });

  it('stops the FX bar stranding its chips at the far right', () => {
    expect(themeSrc).not.toMatch(/\.fx-bar \{[^}]*space-between/);
  });
});

describe('Card layout polish — More menu', () => {
  it('groups items with descriptions instead of one bare list', () => {
    expect(appSrc).toContain('Ask about your spending, holdings and plan');
    expect(appSrc).toContain('Your essentials buffer and coverage');
    expect(appSrc).toContain("Track what you're saving toward");
    expect(appSrc).toContain('Preferences, sync, export and security');
    expect(appSrc).toContain('more-group-label');
    expect(appSrc).not.toContain('more-list');
  });

  it('styles rows as icon-tile menu rows on token colors', () => {
    expect(themeSrc).toMatch(/\.more-row \{[^}]*min-height: 64px/);
    expect(themeSrc).toMatch(/\.more-ico \{[^}]*background: var\(--accent-soft\)/);
    expect(themeSrc).toMatch(/grid-template-columns: auto minmax\(0, 1fr\) auto/);
  });
});

describe('Card layout polish — Recent transactions footer', () => {
  it('separates the Ask Coach button from the last transaction row', () => {
    expect(dashSrc).toContain('home-coach-btn');
    expect(themeSrc).toMatch(/\.home-coach-btn \{[^}]*margin-top: 14px/);
  });
});
