export type NativeCaptureMode='test'|'live';
export interface NativeCaptureFlags{productionTest:boolean;stagingTest:boolean;live:boolean;liveShortcutReady:boolean}
export function pairingMode(pairing:{purpose?:NativeCaptureMode}):NativeCaptureMode{return pairing.purpose==='live'?'live':'test';}
/** Exact origin/project matches. An old setup never implicitly opts into live. */
export function resolveNativeCaptureMode(origin:string,project:string,flags:NativeCaptureFlags,mode:NativeCaptureMode){
 const prod=origin==='https://nekopocket.pages.dev'&&project==='https://tewaulkfcrakeyedxunj.supabase.co';
 const stage=origin==='https://nekopocket-staging.pages.dev'&&project==='https://xhrggxsbugsjglsyqngx.supabase.co';
 if(!prod&&!stage)return null;
 if(mode==='live')return flags.live&&flags.liveShortcutReady?{project,route:'apple-pay-live',shortcut:'/nekopocket-apple-pay-live.shortcut'}:null;
 if((prod&&flags.productionTest)||(stage&&flags.stagingTest))return {project,route:'apple-pay-native',shortcut:prod?'/nekopocket-apple-pay-prod-test.shortcut':'/nekopocket-apple-pay-test.shortcut'};
 return null;
}
export function nativeCaptureSetupSteps(){return ['Copy setup, download the Shortcut, then paste the setup when asked.', 'In Shortcuts, create a Wallet Transaction automation for one card. Add Run Shortcut → nekopocket-apple-pay-live; expand Input → Transaction. Enable it (Run Immediately on older iOS).', 'Check Expense inbox after your next eligible payment. Pending payments are confirmed against your statement.'];}
