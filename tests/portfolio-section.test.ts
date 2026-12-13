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

  it('gates every Manage tab on section and never gates the dashboard', () => {
    expect(invSrc).toContain("{section === 'accounts' && (");
    expect(invSrc).toContain("{section === 'add' && (");
    expect(invSrc).toContain("{section === 'tools' && (");
    expect(invSrc).toContain("{section === 'fire' && (");
    expect(invSrc).not.toContain("{section === 'overview'");
  });

  it('routes every jump-to-Add flow through setSection', () => {
    expect(invSrc).toContain("setSection('add')");
    expect(invSrc).not.toContain('setManageTab');
  });

  it('renders the gated sections below the dropdown and the dashboard above it', () => {
    const dropdown = invSrc.indexOf('aria-label="Portfolio section"');
    expect(dropdown).toBeGreaterThan(invSrc.indexOf('MAIN 2-COL GRID'));
    expect(invSrc.indexOf("{section === 'rebalancer' &&")).toBeGreaterThan(dropdown);
    expect(invSrc.indexOf("{section === 'breakdown' &&")).toBeGreaterThan(dropdown);
  });

  it('keeps the empty-data guards on the moved sections', () => {
    expect(invSrc).toContain("{section === 'rebalancer' && investRows.length > 0 &&");
    expect(invSrc).toContain("{section === 'breakdown' && accountRows.length > 0 &&");
  });
});
