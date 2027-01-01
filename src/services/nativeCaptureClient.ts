/** Isolated staging and production test-only. Never send the user's vault or private key to the capture endpoint. */
import {cloudEndpoints,getSupabase} from './supabase';
import {createNativePairing,openNativeEnvelope,type NativeEnvelope} from '../../prototypes/apple-pay/native-capture';
import type {CaptureEvent} from '../domain/expenseCapture';
const STAGING='https://xhrggxsbugsjglsyqngx.supabase.co';
const ORIGIN='https://nekopocket-staging.pages.dev';
const PROD='https://tewaulkfcrakeyedxunj.supabase.co';
const PROD_ORIGIN='https://nekopocket.pages.dev';
import {PROD_NATIVE_TEST_ALIAS} from '../domain/nativeCaptureTest';
export interface NativeCapturePairing{deviceId:string;alias:string;writeToken:string;publicKey:JsonWebKey;privateKey:JsonWebKey;registered:boolean;revoked?:boolean}
export function nativeCaptureProductionTest(){return import.meta.env.VITE_NATIVE_CAPTURE_PROD_TEST==='true'&&typeof window!=='undefined'&&window.location.origin===PROD_ORIGIN&&cloudEndpoints()?.url===PROD;}
export function nativeCaptureEnabled(){return nativeCaptureProductionTest()||(import.meta.env.VITE_NATIVE_CAPTURE_STAGE==='true'&&typeof window!=='undefined'&&window.location.origin===ORIGIN&&cloudEndpoints()?.url===STAGING);}
export const nativeCaptureTestAlias=PROD_NATIVE_TEST_ALIAS;
function captureProject(){return nativeCaptureProductionTest()?PROD:STAGING;}
export function nativeCaptureShortcutUrl(){return nativeCaptureProductionTest()?'/nekopocket-apple-pay-prod-test.shortcut':'/nekopocket-apple-pay-test.shortcut';}
export async function newNativeCapturePairing(alias:string):Promise<NativeCapturePairing>{const trimmed=alias.trim();if(!trimmed||trimmed.length>60||/\d{13,19}/.test(trimmed.replace(/[ -]/g,''))||/[\x00-\x1f\x7f]/.test(trimmed))throw Error('Use a friendly account name, never a card number.');const p=await createNativePairing();return {deviceId:p.deviceId,alias:trimmed,writeToken:p.writeToken,publicKey:await crypto.subtle.exportKey('jwk',p.publicKey),privateKey:await crypto.subtle.exportKey('jwk',p.privateKey),registered:false};}
export const nativeCaptureIngestUrl=()=>captureProject()+'/functions/v1/apple-pay-native/ingest';
async function ownerCall<T>(operation:'pair'|'pull'|'ack'|'revoke',body:object,scope:string):Promise<T>{if(!nativeCaptureEnabled())throw Error('Apple Pay capture unavailable.');const sb=getSupabase();const c=cloudEndpoints();if(!sb||!c)throw Error('Sign in first.');const session=(await sb.auth.getSession()).data.session;if(!session?.access_token||session.user.id!==scope)throw Error('Sign in first.');const response=await fetch(captureProject()+'/functions/v1/apple-pay-native/'+operation,{method:'POST',redirect:'error',cache:'no-store',credentials:'omit',headers:{authorization:'Bearer '+session.access_token,apikey:c.anonKey,'content-type':'application/json'},body:JSON.stringify(body)});if(!response.ok)throw Error('Apple Pay capture is unavailable. Try again.');return await response.json() as T;}
export async function registerNativePair(scope:string,p:NativeCapturePairing){return ownerCall<{status:string}>('pair',{deviceId:p.deviceId,writeToken:p.writeToken,accountAlias:p.alias,publicKey:p.publicKey,consent:'transient-https-v1'},scope);}
export const pullNativeCaptures=(scope:string)=>ownerCall<{envelopes:NativeEnvelope[]}>('pull',{},scope);
export const acknowledgeNativeCaptures=(scope:string,deviceId:string,eventIds:string[])=>ownerCall<{acknowledged:number}>('ack',{deviceId,eventIds},scope);
export const revokeNativePair=(scope:string,deviceId:string)=>ownerCall<{revoked:boolean}>('revoke',{deviceId},scope);
export async function decryptNativeCaptures(envelopes:readonly NativeEnvelope[],pairings:readonly NativeCapturePairing[]):Promise<{event:CaptureEvent;deviceId:string}[]>{const keys=new Map<string,CryptoKey>();const output:{event:CaptureEvent;deviceId:string}[]=[];for(const envelope of envelopes.slice(0,500)){try{const p=pairings.find(x=>x.deviceId===envelope.deviceId&&x.registered);if(!p)continue;let k=keys.get(p.deviceId);if(!k){k=await crypto.subtle.importKey('jwk',p.privateKey,{name:'RSA-OAEP',hash:'SHA-256'},false,['decrypt']);keys.set(p.deviceId,k);}const event=await openNativeEnvelope(k,envelope);if(event.accountAlias!==p.alias)continue;output.push({event,deviceId:p.deviceId});}catch{/* leave unread envelope queued; never log details */}}return output;}
