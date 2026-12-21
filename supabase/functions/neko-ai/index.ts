import { makeEdgeHandler } from './edge.mjs'
const url=Deno.env.get('SUPABASE_URL')??''
// No production staging credentials or secret values are embedded in code.
const production=new URL(url).hostname==='tewaulkfcrakeyedxunj.supabase.co'
Deno.serve(makeEdgeHandler({
  origin:'https://nekopocket.pages.dev',url,
  publishableKey:Deno.env.get('SUPABASE_ANON_KEY')??'',
  serviceKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'',
  enabled:production||Deno.env.get('NEKO_AI_EDGE_STAGE_ENABLED')==='true',
  reuseGemini:production,
}))
