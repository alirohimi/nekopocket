import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(new URL(import.meta.url)));
const appSrc = readFileSync(join(here, '..', 'src', 'App.tsx'), 'utf8');
const settingsSrc = readFileSync(join(here, '..', 'src', 'views', 'SettingsView.tsx'), 'utf8');

describe('sign-out entry points', () => {
  it('renders SignOutButton in the topbar, gated on a signed-in cloud session', () => {
    expect(appSrc).toContain('<SignOutButton');
    expect(appSrc).toContain('auth.cloudAvailable && auth.user');
  });

  it('leaves no second sign-out button in Settings', () => {
    expect(settingsSrc).not.toContain('void auth.signOut()');
  });
  it('does not expose a bulk vault reset in Settings', () => {
    expect(settingsSrc).not.toMatch(/Danger Zone|Erase all data|Reset all data|wipeVault\(|eraseAll\(/i);
  });
});
