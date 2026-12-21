import { proxyNekoAi } from '../../../supabase/functions/neko-ai/proxy.mjs'
export function onRequest({request,env}) {
  return proxyNekoAi(request,env)
}
