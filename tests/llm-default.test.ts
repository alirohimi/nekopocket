// Pure beta AI guard. Existing stored values do not authorize ordinary accounts.
import { describe, it, expect } from 'vitest';
import { resolveLlmConfig } from '../src/ai/resolveLlm';
import type { VaultLlmSlice } from '../src/ai/resolveLlm';
import type { DefaultLlmRow } from '../src/services/admin';
import type { LLMProvider } from '../src/domain/types';

// ---- fixtures ---------------------------------------------------------------
function platform(provider: LLMProvider, key: string, model: string): DefaultLlmRow {
  return { provider, api_key: key, model, key_finger: key ? 'aa' : '', updated_at: 'now' };
}
const noByok: VaultLlmSlice = { prefs: { llmProvider: 'none' }, llmKey: '' };

describe('resolveLlmConfig — admin-only AI config', () => {
  it('platform default (provider+key) is used', () => {
    const cfg = resolveLlmConfig({
      isAdmin: true,
      vault: noByok,
      llmPolicy: undefined,
      defaultLlm: platform('openai', 'sk-platform', 'gpt-4o-mini'),
    });
    expect(cfg?.provider).toBe('openai');
    expect(cfg?.model).toBe('gpt-4o-mini');
    expect(cfg?.apiKey).toBeTruthy();
  });

  it('a different provider on the default is honoured', () => {
    const cfg = resolveLlmConfig({
      isAdmin: true,
      vault: noByok,
      llmPolicy: undefined,
      defaultLlm: platform('gemini', 'sk-google', 'gpt-9'),
    });
    expect(cfg?.provider).toBe('gemini');
    expect(cfg?.model).toBe('gpt-9');
  });

  it('per-user BYOK is IGNORED (there is no BYOK anymore)', () => {
    // A user who "had" a BYOK key gets the platform default, not their own.
    const byokUser: VaultLlmSlice = { prefs: { llmProvider: 'openai', llmModel: 'gpt-4' }, llmKey: 'sk-user' };
    const cfg = resolveLlmConfig({
      isAdmin: true,
      vault: byokUser,
      llmPolicy: undefined,
      defaultLlm: platform('anthropic', 'sk-platform', 'claude-x'),
    });
    expect(cfg?.provider).toBe('anthropic');
    expect(cfg?.model).toBe('claude-x');
  });

  it('per-user admin lock is IGNORED (there is no per-user lock anymore)', () => {
    // Even if a lock row exists, only the platform default matters.
    const byokUser: VaultLlmSlice = { prefs: { llmProvider: 'none' }, llmKey: '' };
    const cfg = resolveLlmConfig({
      isAdmin: true,
      vault: byokUser,
      llmPolicy: undefined,
      defaultLlm: platform('adacode', 'sk-ada', 'ada-x'),
    });
    expect(cfg?.provider).toBe('openai-compat');
    expect(cfg?.baseUrl).toBe('https://api.adacode.ai/v1');
    expect(cfg?.model).toBe('ada-x');
  });

  it('a missing platform row (pre-0003) uses on-device rules', () => {
    const cfg = resolveLlmConfig({
      isAdmin: true,
      vault: noByok,
      llmPolicy: undefined,
      defaultLlm: undefined,
    });
    expect(cfg).toBeNull();
  });

  it("the platform row set to 'none' uses on-device rules", () => {
    const cfg = resolveLlmConfig({
      isAdmin: true,
      vault: noByok,
      llmPolicy: undefined,
      defaultLlm: platform('none', '', ''),
    });
    expect(cfg).toBeNull();
  });

  it('a keyless platform row uses on-device rules', () => {
    const cfg = resolveLlmConfig({
      isAdmin: true,
      vault: noByok,
      llmPolicy: undefined,
      defaultLlm: platform('openai', '', 'gpt-4'),
    });
    expect(cfg).toBeNull();
  });
});

it('does not use a cloud model for an ordinary account even if a stale shared config was cached', () => {
  const cfg = resolveLlmConfig({
    vault: noByok, llmPolicy: undefined,
    defaultLlm: platform('openai', 'synthetic-config', 'fixture-model'),
    isAdmin: false,
  });
  expect(cfg).toBeNull();
});
