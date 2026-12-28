import { makeEdgeHandler, edgeDeploymentConfig } from './edge.mjs'
const url=Deno.env.get('SUPABASE_URL')??''
// No production staging credentials or secret values are embedded in code.
const deployment=edgeDeploymentConfig(url,Deno.env.get('NEKO_AI_EDGE_STAGE_ENABLED')==='true',Deno.env.get('NEKO_AI_STAGE_ORIGIN')??'')
Deno.serve(makeEdgeHandler({
  ...deployment,url,
  publishableKey:Deno.env.get('SUPABASE_ANON_KEY')??'',
  serviceKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'',
}))
