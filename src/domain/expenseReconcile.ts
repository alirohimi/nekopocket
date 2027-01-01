import { isProductionTestObservation } from './nativeCaptureTest';
import type { Expense } from './types';
import { captureKey, captureMinorToAmount, type CaptureEntry } from './expenseCapture';

type StatementExpense = Omit<Expense,'id'|'baseCurrency'|'baseAmount'|'timestamp'|'statementImportRowKey'> & {timestamp?:number};
export interface ReviewedStatementRow {
  rowIndex: number;
  matchEligible: boolean;
  expense: StatementExpense;
}

const normalizeMerchant=(value:string)=>value.normalize('NFKC').toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const WINDOW_MS=48*60*60*1000;
function matchesAmount(a:number,b:number):boolean{return Number.isFinite(a)&&Math.abs(a-b)<1e-8;}
/** A statement row is eligible only with an explicit user-mapped account,
 * valid date, exact original currency/amount and normalized merchant.
 * Even then, never choose between two candidates or two competing rows. */
export function uniqueStatementMatches(inbox: readonly CaptureEntry[],rows:readonly ReviewedStatementRow[],accountAlias:string):Map<number,string>{
  const result=new Map<number,string>();
  if(!accountAlias) return result;
  const possible = new Map<number,string[]>();
  const occurrences=new Map<string,number>();
  for(const row of rows){
    const e=row.expense;
    const merchant=normalizeMerchant(e.merchant);
    if(!row.matchEligible||!merchant||merchant==='unknown'||!Number.isFinite(e.timestamp)||e.originalAmount<=0)continue;
    const keys=inbox.filter(item=>item.state==='pending'&&!isProductionTestObservation(item.event)&&item.event.accountAlias===accountAlias
      &&item.event.currency===e.originalCurrency&&normalizeMerchant(item.event.merchant)===merchant
      &&matchesAmount(captureMinorToAmount(item.event),e.originalAmount)
      &&Math.abs(Date.parse(item.event.capturedAt)-e.timestamp!)<=WINDOW_MS).map(item=>captureKey(item.event));
    possible.set(row.rowIndex,keys);
    for(const key of keys)occurrences.set(key,(occurrences.get(key)??0)+1);
  }
  for(const [index,keys] of possible)if(keys.length===1&&occurrences.get(keys[0])===1)result.set(index,keys[0]);
  return result;
}

/** Stable across renaming and retry. The hash is computed on-device and kept
 * inside the encrypted ledger, never in analytics or remote metadata. */
export async function statementTextDigest(text:string):Promise<string>{
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text.replace(/\r\n/g,'\n')));
  return Array.from(new Uint8Array(bytes), n=>n.toString(16).padStart(2,'0')).join('');
}

/** Atomic pure ledger transition. A duplicate exact row is never re-added.
 * If the original was edited, don't link a new payment against altered data. */
export function commitReviewedStatement(
  existing:readonly Expense[],inbox:readonly CaptureEntry[],documentId:string,
  rows:readonly ReviewedStatementRow[],baseCurrency:string,accountAlias:string,now:number,
):{expenses:Expense[];inbox:CaptureEntry[];added:number;linked:number;replayed:number}{
  if(!/^[a-f0-9]{64}$/.test(documentId))throw new Error('Missing statement identity. Re-open the source document.');
  const ids=new Set<number>();
  for(const row of rows){
    const e=row.expense;
    if(!Number.isSafeInteger(row.rowIndex)||row.rowIndex<0||ids.has(row.rowIndex)||!Number.isFinite(e.originalAmount)||e.originalAmount<=0
      ||!Number.isFinite(e.fxRate)||e.fxRate<=0||!Number.isFinite(e.originalAmount*e.fxRate)||e.category==='Income'
      ||(e.timestamp!==undefined&&!Number.isFinite(e.timestamp))){
      throw new Error('Invalid statement row. Review the amount and currency before importing.');
    }
    ids.add(row.rowIndex);
  }
  const matches=uniqueStatementMatches(inbox,rows,accountAlias);
  const byRow=new Map(existing.filter(e=>e.statementImportRowKey).map(e=>[e.statementImportRowKey,e]));
  const added:Expense[]=[];
  const matched=new Map<string,string>();
  let replayed=0;
  for(const row of rows){
    const key=documentId+':'+row.rowIndex;
    const prior=byRow.get(key);
    const e=row.expense;
    const planned=matches.get(row.rowIndex);
    if(prior){
      replayed++;
      // A replay may reconcile a newly observed capture, but cannot rewrite
      // or link evidence to an altered historical expense.
      if(planned&&prior.originalCurrency===e.originalCurrency&&matchesAmount(prior.originalAmount,e.originalAmount)
        &&normalizeMerchant(prior.merchant)===normalizeMerchant(e.merchant)&&prior.timestamp===e.timestamp){
        matched.set(planned,prior.id);
      }
      continue;
    }
    const expense:Expense={...e,id:'ex-stmt-'+key,statementImportRowKey:key,baseCurrency,
      baseAmount:e.originalAmount*e.fxRate,timestamp:e.timestamp??now};
    added.push(expense);
    if(planned)matched.set(planned,expense.id);
  }
  const finalInbox=inbox.map(item=>{
    const expenseId=matched.get(captureKey(item.event));
    return expenseId?{...item,state:'matched' as const,expenseId}:item;
  });
  return {expenses:[...added,...existing],inbox:finalInbox,added:added.length,linked:matched.size,replayed};
}
