/** Native Shortcut HTTP protocol synthetic prototype. The in-memory repository
 * models authenticated owner sessions, NOT a production database or auth API. */
import {mergeCaptureEvents,parseCaptureFile,type CaptureEvent,type CaptureEntry} from '../../src/domain/expenseCapture';
import {CURRENCIES} from '../../src/domain/enums';
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const hex=(b:Uint8Array)=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const base64=(b:Uint8Array)=>btoa(Array.from(b,x=>String.fromCharCode(x)).join(''));
const unbase64=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const TOKEN=/^[a-f0-9]{64}$/;
const REQUEST=/^[a-zA-Z0-9_-]{16,96}$/;
const currencies=new Set(CURRENCIES.map(c=>c.code));
const MAX_BODY=4096,MAX_PENDING=500,MAX_EVENTS=10000;
const exact=(x:unknown,ks:string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.prototype.hasOwnProperty.call(x,k));
export class CaptureFault extends Error{constructor(readonly status:number,readonly reason?:string){super('Capture rejected');}}
export interface NativePairing{deviceId:string;writeToken:string;publicKey:CryptoKey;privateKey:CryptoKey}
export interface NativeEnvelope{version:1;deviceId:string;eventId:string;wrappedKey:string;iv:string;ciphertext:string}
export async function createNativePairing():Promise<NativePairing>{const keys=await crypto.subtle.generateKey({name:'RSA-OAEP',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['encrypt','decrypt']);return {deviceId:crypto.randomUUID(),writeToken:hex(crypto.getRandomValues(new Uint8Array(32))),publicKey:keys.publicKey,privateKey:keys.privateKey};}
export async function digest(value:string){return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(value))));}
export async function fingerprint(key:CryptoKey,v:string){return hex(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(v))));}
async function eventId(device:string,requestId:string){const hash=await digest(device+':'+requestId);return `${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-8${hash.slice(17,20)}-${hash.slice(20,32)}`;}
function validateEvent(x:unknown):CaptureEvent{return parseCaptureFile(JSON.stringify({version:1,events:[x]}))[0];}
function parseTimestamp(s:unknown):string{if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(s))throw new CaptureFault(400,'invalid_timestamp');const date=new Date(s);const localDay=new Date(s.slice(0,10)+'T00:00:00Z');if(!Number.isFinite(date.getTime())||!Number.isFinite(localDay.getTime())||localDay.toISOString().slice(0,10)!==s.slice(0,10)||Number(s.slice(11,13))>23||Number(s.slice(14,16))>59||Number(s.slice(17,19))>59)throw new CaptureFault(400,'invalid_timestamp');return date.toISOString();}
const paymentKeys=['version','requestId','merchant','accountAlias','amount','currency','timestamp'];
export async function normalize(device:string,x:unknown):Promise<{requestId:string;event:CaptureEvent}>{
 if(!exact(x,paymentKeys)||x.version!==1||typeof x.requestId!=='string'||!REQUEST.test(x.requestId))throw new CaptureFault(400,'invalid_shape');
 if(typeof x.currency!=='string'||!currencies.has(x.currency))throw new CaptureFault(400,'invalid_currency');
 if(typeof x.amount!=='string'||x.amount.length>24)throw new CaptureFault(400,'invalid_amount');
 const digits=new Intl.NumberFormat('en',{style:'currency',currency:x.currency}).resolvedOptions().maximumFractionDigits??2;
 if(!(digits===0?/^\d+$/:/^\d+(?:\.\d{1,2})?$/).test(x.amount))throw new CaptureFault(400,'invalid_amount');
 const [major,minor='']=x.amount.split('.');
 const amountMinor=Number(major)*10**digits+Number(minor.padEnd(digits,'0'));
 if(!Number.isSafeInteger(amountMinor)||amountMinor<=0||amountMinor>1e10)throw new CaptureFault(400,'invalid_amount');
 const capturedAt=parseTimestamp(x.timestamp);
 try{return {requestId:x.requestId,event:validateEvent({source:'apple-pay',sourceEventId:await eventId(device,x.requestId),accountAlias:x.accountAlias,amountMinor,currency:x.currency,capturedAt,merchant:x.merchant})};}
 catch{throw new CaptureFault(400,'invalid_payment_fields');}
}
/** Live Shortcuts may serialize a currency value as a JSON number or a
 * currency-prefixed string. Accept only exact, unambiguous equivalents.
 * Never infer the currency, decimal separator or missing transaction fields. */
export function canonicalizeLiveWalletInput(raw:unknown):unknown {
 if(!exact(raw,paymentKeys))throw new CaptureFault(400,'invalid_shape');
 const currency=typeof raw.currency==='string'?raw.currency.trim():raw.currency;
 if(typeof currency!=='string'||!currencies.has(currency))throw new CaptureFault(400,'invalid_currency');
 let amount=typeof raw.amount==='number'&&Number.isFinite(raw.amount)?String(raw.amount):raw.amount;
 if(typeof amount==='string'){
   if(amount.length>48)throw new CaptureFault(400,'invalid_amount');
   let amountText=amount.trim();
   const labels=currency==='MYR'?['MYR','RM']:[currency];
   for(const label of labels){
     if(amountText.startsWith(label)){amountText=amountText.slice(label.length).trim();break;}
     if(amountText.endsWith(label)){amountText=amountText.slice(0,-label.length).trim();break;}
   }
   // Require an explicit decimal point for grouped values, avoiding comma ambiguity.
   if(/^\d{1,3}(?:,\d{3})+\.\d{1,2}$/.test(amountText))amountText=amountText.replace(/,/g,'');
   amount=amountText;
 }
 const timestamp=typeof raw.timestamp==='string'?raw.timestamp.replace(/([+-]\d{2})(\d{2})$/,'$1:$2'):raw.timestamp;
 return {...raw,version:raw.version==='1'?1:raw.version,currency,amount,timestamp};
}

const aad=(deviceId:string,id:string)=>enc.encode(`neko-native-capture-v1:${deviceId}:${id}`);
export async function seal(key:CryptoKey,deviceId:string,event:CaptureEvent):Promise<NativeEnvelope>{const raw=crypto.getRandomValues(new Uint8Array(32));const iv=crypto.getRandomValues(new Uint8Array(12));try{const aes=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt']);const [wrapped,cipher]=await Promise.all([crypto.subtle.encrypt({name:'RSA-OAEP'},key,raw),crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(deviceId,event.sourceEventId),tagLength:128},aes,enc.encode(JSON.stringify(event)))]);return {version:1,deviceId,eventId:event.sourceEventId,wrappedKey:base64(new Uint8Array(wrapped)),iv:base64(iv),ciphertext:base64(new Uint8Array(cipher))};}finally{raw.fill(0);}}
export async function openNativeEnvelope(privateKey:CryptoKey,e:NativeEnvelope):Promise<CaptureEvent>{if(e.version!==1||!UUID.test(e.deviceId)||!UUID.test(e.eventId)||e.wrappedKey.length>1024||e.iv.length!==16||e.ciphertext.length>8192)throw Error('Invalid envelope');const raw=new Uint8Array(await crypto.subtle.decrypt({name:'RSA-OAEP'},privateKey,unbase64(e.wrappedKey)));try{if(raw.length!==32)throw Error('Invalid envelope');const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:unbase64(e.iv),additionalData:aad(e.deviceId,e.eventId),tagLength:128},key,unbase64(e.ciphertext));const event=validateEvent(JSON.parse(dec.decode(bytes)));if(event.sourceEventId!==e.eventId)throw Error('Invalid envelope');return event;}finally{raw.fill(0);}}
interface Device{owner:string;credentialHash:string;aliasFingerprint:string;publicKey:CryptoKey;revoked:boolean;inbox:Map<string,NativeEnvelope>;seen:Map<string,string>}
const sameEnvelope=(a:NativeEnvelope,b:NativeEnvelope)=>a.deviceId===b.deviceId&&a.eventId===b.eventId&&a.version===b.version&&a.ciphertext===b.ciphertext&&a.iv===b.iv&&a.wrappedKey===b.wrappedKey;
/** Only stores opaque encrypted envelopes, keyed replay fingerprints and routing metadata. */
export class NativeCaptureRelay{
 private devices=new Map<string,Device>();
 private fingerprintKey=crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign']);
 async register(owner:string,deviceId:string,token:string,publicKey:CryptoKey,alias:string){if(!owner||!UUID.test(deviceId)||!TOKEN.test(token)||publicKey.type!=='public'||publicKey.algorithm.name!=='RSA-OAEP'||(publicKey.algorithm as RsaHashedKeyAlgorithm).modulusLength<2048)throw new CaptureFault(400);try{validateEvent({source:'apple-pay',sourceEventId:deviceId,accountAlias:alias,amountMinor:1,currency:'MYR',capturedAt:'2027-01-01T00:00:00.000Z',merchant:'Test'});}catch{throw new CaptureFault(400);}const credentialHash=await digest(token);const aliasFingerprint=await fingerprint(await this.fingerprintKey,deviceId+':'+alias.trim());if(this.devices.has(deviceId)||[...this.devices.values()].some(d=>d.credentialHash===credentialHash))throw new CaptureFault(409);this.devices.set(deviceId,{owner,credentialHash,aliasFingerprint,publicKey,revoked:false,inbox:new Map(),seen:new Map()});}
 async authorize(deviceId:string,token:string){if(!UUID.test(deviceId)||!TOKEN.test(token))throw new CaptureFault(401);const hash=await digest(token);const d=this.devices.get(deviceId);if(!d||d.revoked||d.credentialHash!==hash)throw new CaptureFault(401);return d;}
 async ingest(deviceId:string,token:string,payload:unknown):Promise<'queued'|'replay'>{const d=await this.authorize(deviceId,token);const {event}=await normalize(deviceId,payload);if(await fingerprint(await this.fingerprintKey,deviceId+':'+event.accountAlias)!==d.aliasFingerprint)throw new CaptureFault(400);const hash=await fingerprint(await this.fingerprintKey,deviceId+':'+JSON.stringify(event));const known=d.seen.get(event.sourceEventId);if(known){if(known!==hash)throw new CaptureFault(409);return 'replay';}const envelope=await seal(d.publicKey,deviceId,event);if(d.revoked)throw new CaptureFault(401);const existing=d.seen.get(event.sourceEventId);if(existing){if(existing!==hash)throw new CaptureFault(409);return 'replay';}if(d.inbox.size>=MAX_PENDING||d.seen.size>=MAX_EVENTS)throw new CaptureFault(429);d.inbox.set(event.sourceEventId,envelope);d.seen.set(event.sourceEventId,hash);return 'queued';}
 pull(owner:string){return [...this.devices.values()].filter(d=>d.owner===owner).flatMap(d=>[...d.inbox.values()].map(e=>({...e})));}
 ack(owner:string,envelopes:readonly NativeEnvelope[]){let n=0;for(const e of envelopes){const d=this.devices.get(e.deviceId);const stored=d?.inbox.get(e.eventId);if(d?.owner===owner&&stored&&sameEnvelope(e,stored)){d.inbox.delete(e.eventId);n++;}}return n;}
 revoke(owner:string,deviceId:string){const d=this.devices.get(deviceId);if(!d||d.owner!==owner)return false;d.revoked=true;return true;}
}
export async function boundedBody(req:Request):Promise<unknown>{if(!req.body)throw new CaptureFault(400);const reader=req.body.getReader();let length=0;const chunks:Uint8Array[]=[];try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>MAX_BODY){await reader.cancel();throw new CaptureFault(413);}chunks.push(value);}}finally{reader.releaseLock();}const b=new Uint8Array(length);let cursor=0;for(const c of chunks){b.set(c,cursor);cursor+=c.byteLength;}try{return JSON.parse(dec.decode(b));}catch{throw new CaptureFault(400);}finally{b.fill(0);}}
export const reply=(status:number,body:object)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
/** Portable HTTP boundary. Auth before body decoding. No logging/body reflection. */
export const makeNativeHandler=(relay:NativeCaptureRelay)=>(async(req:Request):Promise<Response>=>{try{if(req.method!=='POST')return reply(405,{error:'method_not_allowed'});const device=req.headers.get('x-neko-device')??'',bearer=req.headers.get('authorization')??'';const match=/^Bearer ([a-f0-9]{64})$/.exec(bearer);if(!match)throw new CaptureFault(401);await relay.authorize(device,match[1]);if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')??''))throw new CaptureFault(400);const result=await relay.ingest(device,match[1],await boundedBody(req));return reply(result==='queued'?202:200,{status:result});}catch(e){const code=e instanceof CaptureFault?e.status:500;return reply(code,{error:'capture_rejected'});}});
export async function syncNativeCaptures(relay:NativeCaptureRelay,owner:string,getKey:(device:string)=>CryptoKey|undefined,inbox:readonly CaptureEntry[],commitDurable:(next:CaptureEntry[])=>Promise<void>){const valid:{e:NativeEnvelope;event:CaptureEvent}[]=[];let rejected=0;for(const e of relay.pull(owner)){try{const key=getKey(e.deviceId);if(!key)throw Error('Missing pairing key');valid.push({e,event:await openNativeEnvelope(key,e)});}catch{rejected++;}}if(!valid.length)return {added:0,acknowledged:0,rejected};const merged=mergeCaptureEvents(inbox,valid.map(v=>v.event));await commitDurable(merged.entries);return {added:merged.added,acknowledged:relay.ack(owner,valid.map(v=>v.e)),rejected};}
