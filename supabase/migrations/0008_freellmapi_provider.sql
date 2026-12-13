-- ============================================================================
-- OmniFlow — 0008: 'freellmapi' LLM provider (FreeLLMAPI gateway).
--
-- Run ONCE in the Supabase SQL editor, the same way 0001–0007 were run.
--
-- What this adds:
--   * Adds 'freellmapi' to the provider CHECK constraints on both
--     omniflow_llm_default and omniflow_llm_policy tables.
--   * FreeLLMAPI uses an OpenAI-compatible endpoint at
--     https://api.freellmapi.com/v1 with models like claude-sonnet-4-5,
--     gpt-4o, gpt-4o-mini.
-- Pre-0008 databases keep working: the app treats unknown providers as invalid.
-- ============================================================================

alter table public.omniflow_llm_policy  drop constraint if exists omniflow_llm_policy_provider_check;
alter table public.omniflow_llm_default drop constraint if exists omniflow_llm_default_provider_check;

alter table public.omniflow_llm_policy  add constraint omniflow_llm_policy_provider_check
  check (provider in ('none','openai','anthropic','gemini','adacode','openai-compat','freellmapi'));
alter table public.omniflow_llm_default add constraint omniflow_llm_default_provider_check
  check (provider in ('none','openai','anthropic','gemini','adacode','openai-compat','freellmapi'));
