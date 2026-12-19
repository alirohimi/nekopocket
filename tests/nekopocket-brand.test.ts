import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
describe('NekoPocket app brand', () => {
  it('brands the shell, sign-in, installed app and share page', () => {
    expect(read('index.html')).toContain('<title>NekoPocket');
    expect(read('src/views/AccountGate.tsx')).toContain('Sign in to NekoPocket');
    expect(read('src/App.tsx')).toContain('<h1>NekoPocket</h1>');
    expect(JSON.parse(read('public/manifest.webmanifest')).short_name).toBe('NekoPocket');
    expect(read('public/404.html')).toContain('Back to NekoPocket');
  });
  it('uses a distinct versioned logo asset and refreshes installed app caching', () => {
    expect(read('public/nekopocket-mark.svg')).toContain('viewBox="0 0 64 64"');
    expect(read('src/App.tsx')).toContain('nekopocket-mark.svg');
    expect(read('public/sw.js')).toContain("./nekopocket-mark.svg");
    expect(read('public/sw.js')).not.toContain("const CACHE = 'omniflow-v5'");
  });
  it('retains the existing cloud vault table', () => {
    expect(read('src/services/cloudVault.ts')).toContain("'omniflow_vaults'");
  });
});
