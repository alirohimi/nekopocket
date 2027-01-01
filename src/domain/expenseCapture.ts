import { CURRENCIES } from './enums';

export const MAX_CAPTURE_BYTES = 262_144;
const MAX_BATCH_EVENTS = 500;
const MAX_AMOUNT_MINOR = 10_000_000_000;
const supportedCurrencies = new Set(CURRENCIES.map(c => c.code));
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Unverified observation from a user-owned device. Not a posted bank record. */
export interface CaptureEvent {
  source: 'apple-pay';
  sourceEventId: string;
  accountAlias: string;
  amountMinor: number;
  currency: string;
  capturedAt: string;
  merchant: string;
}
export interface CaptureEntry { event: CaptureEvent; state: 'pending' | 'needs-review' | 'dismissed' | 'matched'; expenseId?: string }
export interface CaptureMergeResult { entries: CaptureEntry[]; added: number; conflicts: number; replayed: number }

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every(key => Object.prototype.hasOwnProperty.call(value,key));
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function cleanText(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= limit && !/[\x00-\x1f\x7f]/.test(value);
}
function hasCardNumber(value: string): boolean {
  return /\d{13,19}/.test(value.replace(/[ -]/g,''));
}

/** The Shortcuts event UUID is minted once on capture, across accounts. A
 * changed alias for that UUID is a conflict, not a second expense. */
export const captureKey = (event: CaptureEvent): string => event.source + ':' + event.sourceEventId.toLowerCase();
function equivalent(a: CaptureEvent,b: CaptureEvent): boolean {
  return captureKey(a)===captureKey(b) && a.accountAlias===b.accountAlias && a.amountMinor===b.amountMinor
    && a.currency===b.currency && a.capturedAt===b.capturedAt && a.merchant===b.merchant;
}
export function captureMinorToAmount(event: Pick<CaptureEvent,'currency'|'amountMinor'>): number {
  const digits=new Intl.NumberFormat('en',{style:'currency',currency:event.currency}).resolvedOptions().maximumFractionDigits ?? 2;
  return event.amountMinor / 10**digits;
}

/** All-or-nothing validation. Never infer posting or category from a device event. */
export function parseCaptureFile(text: string): CaptureEvent[] {
  if (text.length > MAX_CAPTURE_BYTES || new TextEncoder().encode(text).byteLength > MAX_CAPTURE_BYTES) {
    throw new Error('Capture file too large.');
  }
  let input: unknown;
  try { input=JSON.parse(text); } catch { throw new Error('Invalid capture JSON.'); }
  if (!record(input) || !hasOnlyKeys(input,['version','events']) || input.version!==1
      || !Array.isArray(input.events) || input.events.length===0 || input.events.length>MAX_BATCH_EVENTS) {
    throw new Error('Unsupported capture format. Use a version 1 file with 1–500 events.');
  }
  const unique=new Map<string,CaptureEvent>();
  for (const raw of input.events as unknown[]) {
    if (!record(raw) || !hasOnlyKeys(raw,['source','sourceEventId','accountAlias','amountMinor','currency','capturedAt','merchant'])
      || raw.source!=='apple-pay' || typeof raw.sourceEventId!=='string' || !uuid.test(raw.sourceEventId)
      || !cleanText(raw.accountAlias,60) || hasCardNumber(raw.accountAlias)
      || !cleanText(raw.merchant,160) || hasCardNumber(raw.merchant)
      || typeof raw.amountMinor!=='number' || !Number.isSafeInteger(raw.amountMinor) || raw.amountMinor<=0 || raw.amountMinor>MAX_AMOUNT_MINOR
      || typeof raw.currency!=='string' || !supportedCurrencies.has(raw.currency)
      || typeof raw.capturedAt!=='string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(raw.capturedAt)
      || !Number.isFinite(Date.parse(raw.capturedAt)) || new Date(raw.capturedAt).toISOString()!==raw.capturedAt) {
      throw new Error('Capture contains an invalid or unsupported event. No events were imported.');
    }
    const event:CaptureEvent={source:'apple-pay',sourceEventId:raw.sourceEventId.toLowerCase(),accountAlias:raw.accountAlias.trim(),
      amountMinor:raw.amountMinor,currency:raw.currency,capturedAt:raw.capturedAt,merchant:raw.merchant.trim()};
    const key=captureKey(event); const prior=unique.get(key);
    if (prior&&!equivalent(prior,event)) throw new Error('Conflicting capture identifiers. No events were imported.');
    unique.set(key,event);
  }
  return [...unique.values()];
}

export function mergeCaptureEvents(existing: readonly CaptureEntry[],incoming:readonly CaptureEvent[]):CaptureMergeResult {
  const entries=[...existing];
  const byKey=new Map(entries.map((entry,i)=>[captureKey(entry.event),i]));
  let added=0,conflicts=0,replayed=0,changed=false;
  for(const event of incoming){
    const key=captureKey(event); const i=byKey.get(key);
    if(i===undefined){byKey.set(key,entries.length);entries.push({event,state:'pending'});added++;changed=true;continue;}
    const prev=entries[i];
    if(equivalent(prev.event,event)){replayed++;continue;}
    conflicts++;
    if(prev.state!=='dismissed'&&prev.state!=='matched'&&prev.state!=='needs-review'){
      entries[i]={...prev,state:'needs-review'};changed=true;
    }
  }
  return {entries:changed?entries:existing as CaptureEntry[],added,conflicts,replayed};
}
export function dismissCaptureEvent(existing:readonly CaptureEntry[],key:string):CaptureEntry[] {
  const i=existing.findIndex(e=>captureKey(e.event)===key&&(e.state==='pending'||e.state==='needs-review'));
  if(i<0)return existing as CaptureEntry[];
  return existing.map((e,index)=>index===i?{...e,state:'dismissed'}:e);
}
