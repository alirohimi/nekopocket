import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/**
 * Regression guard: the Portfolio view used to render every section at
 * once (rebalancer, chart, breakdown table, four Manage tabs) — a wall
 * of content users had to scroll to find anything. It now shows the
 * dashboard plus exactly one section picked from a single ThemedSelect.
 * Source-level, same approach as disclosure.test.ts (node environment).
 */
const here = dirname(fileURLToPath(new URL(import.meta.url)));
const invSrc = readFileSync(join(here, '..', 'src', 'views', 'InvestmentsView.tsx'), 'utf8');

describe('Portfolio section dropdown', () => {
  it('drives the page from one section state that defaults to the dashboard', () => {
    expect(invSrc).toContain("type PageSection = 'overview' | 'rebalancer' | 'breakdown' | 'accounts' | 'add' | 'tools' | 'fire';");
    expect(invSrc).toContain("const [section, setSection] = useState<PageSection>('overview');");
    expect(invSrc).not.toContain('manageTab');
  });

  it('offers all seven sections in one themed dropdown', () => {
    expect(invSrc).toContain('aria-label="Portfolio section"');
    for (const v of ['overview', 'rebalancer', 'breakdown', 'accounts', 'add', 'tools', 'fire']) {
      expect(invSrc).toContain(`value: '${v}'`);
    }
  });

  it('gates every Manage tab and the allocation dashboard on section', () => {
    expect(invSrc).toContain("{section === 'accounts' && (");
    expect(invSrc).toContain("{section === 'add' && (");
    expect(invSrc).toContain("{section === 'tools' && (");
    expect(invSrc).toContain("{section === 'fire' && (");
    // The allocation dashboard (Asset Allocation + inspector + Target Strategy)
    // is Overview-only; picking any other section hides it.
    expect(invSrc).toContain("{section === 'overview' && (");
    const gate = invSrc.indexOf("{section === 'overview' && (");
    expect(invSrc.indexOf('MAIN 2-COL GRID')).toBeLessThan(gate);
    expect(invSrc.indexOf('<div className="grid-12">')).toBeGreaterThan(gate);
  });

  it('routes every jump-to-Add flow through setSection', () => {
    expect(invSrc).toContain("setSection('add')");
    expect(invSrc).not.toContain('setManageTab');
  });

  it('puts the dropdown right after the KPI cards and the dashboard below it', () => {
    const dropdown = invSrc.indexOf('aria-label="Portfolio section"');
    const kpis = invSrc.indexOf('kpi-grid-4');
    const grid = invSrc.indexOf('MAIN 2-COL GRID');
    expect(kpis).toBeGreaterThan(-1);
    expect(dropdown).toBeGreaterThan(kpis); // picker sits after the KPI cards...
    expect(dropdown).toBeLessThan(grid); // ...and above the allocation dashboard (visible without scrolling)
    expect(invSrc.indexOf("{section === 'rebalancer' &&")).toBeGreaterThan(dropdown);
    expect(invSrc.indexOf("{section === 'breakdown' &&")).toBeGreaterThan(dropdown);
  });

  it('keeps the empty-data guards on the moved sections', () => {
    expect(invSrc).toContain("{section === 'rebalancer' && investRows.length > 0 &&");
    expect(invSrc).toContain("{section === 'breakdown' && accountRows.length > 0 &&");
  });
});

/**
 * Coverage guard (ship audit 2026-12-13): the interactive wiring — dropdown
 * onChange, the jump entry points, and the empty-vault copy — had no
 * assertions at all. These are source-level because the repo has no
 * view-render harness (node environment).
 */
describe('Portfolio jump wiring & resilience', () => {
  it('wires the dropdown onChange straight into the section state', () => {
    expect(invSrc).toContain('onChange={(v: string) => setSection(v as PageSection)}');
  });

  it('selects Add and scrolls the section picker into view on jump', () => {
    const start = invSrc.indexOf('const jumpToAdd');
    expect(start).toBeGreaterThan(-1);
    const body = invSrc.slice(start, start + 240);
    expect(body).toContain("setSection('add')");
    expect(body).toContain('manageRef.current?.scrollIntoView');
    // The scroll target must wrap the dropdown, not an unrelated node.
    const wrapper = invSrc.indexOf('<div ref={manageRef}>');
    expect(wrapper).toBeGreaterThan(-1);
    expect(invSrc.indexOf('aria-label="Portfolio section"')).toBeGreaterThan(wrapper);
  });

  it('routes every in-page jump entry point through jumpToAdd', () => {
    // Header "+ Add Account / Holding", "+ New Account", "+ Add Holding".
    const clicks = invSrc.match(/onClick=\{jumpToAdd\}/g) ?? [];
    expect(clicks.length).toBeGreaterThanOrEqual(3);
    // Row action keeps its setAccountId half alongside the jump.
    expect(invSrc).toContain('setAccountId(a.id); jumpToAdd();');
    // No jump entry point may go back to an inline section switch.
    expect(invSrc).not.toContain("() => setSection('add')");
  });

  it('keeps empty-vault copy on the accounts and holdings sections', () => {
    expect(invSrc).toContain('No accounts yet');
    expect(invSrc).toContain('No holdings yet');
  });

  it('leaves no trace of the old Manage Portfolio tab strip', () => {
    expect(invSrc.toLowerCase()).not.toContain('manage portfolio');
    expect(invSrc).not.toContain('subtabs');
  });
});
