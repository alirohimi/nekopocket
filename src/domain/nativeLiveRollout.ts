export type NativeLiveRollout='disabled'|'admin-pilot'|'general';
const STAGING='https://xhrggxsbugsjglsyqngx.supabase.co',PRODUCTION='https://tewaulkfcrakeyedxunj.supabase.co';
/** Separate global on-switch from the production audience. Conflicting switches fail closed. */
export function nativeLiveRollout(project:string,enabled:boolean,adminPilot:boolean,general:boolean):NativeLiveRollout{
 if(!enabled)return 'disabled';if(project===STAGING)return 'general';if(project!==PRODUCTION||adminPilot===general)return 'disabled';return adminPilot?'admin-pilot':'general';
}
export function nativeLiveVisible(rollout:NativeLiveRollout,isAdmin:boolean){return rollout==='general'||(rollout==='admin-pilot'&&isAdmin);}
