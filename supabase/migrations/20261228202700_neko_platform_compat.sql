-- Narrow, idempotent metadata-only conversion of the old platform provider.
-- The previous AdaCode relay ignored base_url, so an old provider may still
-- have another gateway's URL. Set the exact known legacy destination.
-- Do not modify the stored key, model, thinking, per-user policy or vaults.
begin;
set local lock_timeout = '5s';
update public.omniflow_llm_default
set provider = 'openai-compat',
    base_url = 'https://api.adacode.ai/v1'
where row_id = 'default' and provider = 'adacode';
commit;
