// Client beta uses on-device rules unless an authenticated admin configured AI.
// Never fall back to a cloud model or restore a dormant vault key implicitly.

import type { LLMConfig } from './categorize';
import { displayPlatformConfig, validPlatformConfig } from '../lib/platformAiConfig';
import type { LLMProvider } from '../domain/types';
import type { LlmPolicyRow, DefaultLlmRow } from '../services/admin';

/** Minimal vault slice the resolver needs (avoids a full VaultBlob import). */
export interface VaultLlmSlice {
  prefs: { llmProvider: LLMProvider; llmModel?: string };
  llmKey: string; // encrypted-at-rest BYOK key; '' when not set
}

export interface ResolveArgs {
  isAdmin: boolean;
  vault: VaultLlmSlice | null;
  llmPolicy: LlmPolicyRow | undefined;
  defaultLlm: DefaultLlmRow | undefined;
}

/**
 * Retired provider id (migration 0008). Stored rows may still carry it, so
 * callers treat it as "unset" rather than an unknown provider.
 */
const RETIRED_PROVIDERS = new Set(['freellmapi']);

/** Resolves AI for confirmed admins only. Existing personal keys stay in the vault. */
export function resolveLlmConfig(args: ResolveArgs): LLMConfig | null {
  if (!args.isAdmin) return null;
  const def = args.defaultLlm;
  if (
    def &&
    def.provider !== 'none' &&
    def.api_key &&
    !RETIRED_PROVIDERS.has(def.provider as string)
  ) {
    const thinking = (['low', 'medium', 'high'] as const).includes(def.thinking as 'low')
      ? (def.thinking as 'low' | 'medium' | 'high')
      : 'medium';
    const config=displayPlatformConfig(def);
    if(config.provider==='none')return null;
    if(config.provider==='openai-compat'&&!validPlatformConfig(config.provider,config.baseUrl,config.model))return null;
    return {
      provider: config.provider,
      apiKey: def.api_key,
      model: def.model?.trim() || undefined,
      baseUrl: config.baseUrl || undefined,
      thinking,
    };
  }
  return null;
}
