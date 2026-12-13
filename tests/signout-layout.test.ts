import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(new URL(import.meta.url)));
const themeSrc = readFileSync(join(here, '..', 'src', 'theme.css'), 'utf8');

describe('sign-out button layout', () => {
  it('uses the 36px header geometry with a danger state', () => {
    expect(themeSrc).toMatch(/\.signoutbtn \{[^}]*height: 36px/);
    expect(themeSrc).toContain('.signoutbtn.armed');
    expect(themeSrc).toMatch(/\.signoutbtn\.armed \{[^}]*--bad/);
  });

  it('hides the text label below 768px so the topbar cannot overflow', () => {
    expect(themeSrc).toMatch(
      /@media \(max-width: 767px\) \{[\s\S]{0,400}\.signoutbtn \{[^}]*width: 36px[\s\S]{0,200}\.so-label \{ display: none; \}/,
    );
  });
});
