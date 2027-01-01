import type { Contribution, InvestmentAccount } from '../domain/types';

const DAY=86_400_000;
const MY_OFFSET=8*3_600_000;
const round=(v:number)=>Math.round(v*100)/100;
const validTime=(v:unknown,now:number):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=now;
const day=(v:number)=>Math.floor((v+MY_OFFSET)/DAY);
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;
export type ContributionStatus='covered'|'pending-estimate'|'needs-review';
export type ContributionReconciliation={
 pendingBase:number;reviewBase:number;
 statuses:Record<string,ContributionStatus>;
};

/** A dated account balance, calibration, or statement can cover contributions.
 * Quotes and generic lastUpdated timestamps cannot establish that a transfer
 * was included. A statement is end-of-day; a manually entered same-day value
 * is ambiguous because the log's investment date has only day precision. */
export function contributionValuationAnchor(account:InvestmentAccount,now:number):{at:number;kind:'statement'|'broker'}|null {
 const anchors:{at:number;kind:'statement'|'broker'}[]=[];
 const statement=account.stashAwayStatement?.anchor;
 if(statement&&/^\d{4}-\d{2}-\d{2}$/.test(statement.asOf)&&Number.isFinite(statement.verifiedMyr)&&statement.verifiedMyr>=0){
   const start=Date.parse(statement.asOf+'T00:00:00+08:00');
   if(Number.isFinite(start)&&new Date(start+MY_OFFSET).toISOString().slice(0,10)===statement.asOf&&start+DAY-1<=now)
     anchors.push({at:start+DAY-1,kind:'statement'});
 }
 if(positive(account.brokerValueBase)&&validTime(account.brokerValueAt,now))anchors.push({at:account.brokerValueAt,kind:'broker'});
 for(const sample of account.calibHistory??[]){
   if(validTime(sample.at,now)&&positive(sample.brokerValueBase))anchors.push({at:sample.at,kind:'broker'});
 }
 return anchors.sort((a,b)=>b.at-a.at)[0]??null;
}
export function reconcileContributions(account:InvestmentAccount,contributions:readonly Contribution[],now:number):ContributionReconciliation {
 const statuses:Record<string,ContributionStatus>=Object.create(null);
 let pendingBase=0,reviewBase=0;
 const anchor=contributionValuationAnchor(account,now);
 const canEstimate=account.accountType==='robo'||positive(account.brokerValueBase);
 for(const c of contributions){
   if(c.accountId!==account.id||!positive(c.amountBase)||statuses[c.id])continue;
   let status:ContributionStatus;
   if(c.valuationIncluded===true)status='covered';
   else if(!validTime(c.date,now)||!anchor)status='needs-review';
   else if(day(c.date)<day(anchor.at)||anchor.kind==='statement'&&day(c.date)===day(anchor.at))status='covered';
   else if(day(c.date)===day(anchor.at))status='needs-review';
   else if(validTime(account.holdingsUnitsUpdatedAt,now)&&day(account.holdingsUnitsUpdatedAt)>=day(c.date))status='needs-review';
   else status=canEstimate?'pending-estimate':'needs-review';
   statuses[c.id]=status;
   if(status==='pending-estimate')pendingBase+=c.amountBase;
   if(status==='needs-review')reviewBase+=c.amountBase;
 }
 return {pendingBase:round(pendingBase),reviewBase:round(reviewBase),statuses};
}

/** The cumulative capital field includes contributions until an authoritative
 * absolute capital reset supersedes them. Removing a history row must never
 * subtract from a later manually-entered absolute balance. */
export function capitalAfterContributionRemoval(account:InvestmentAccount,contribution:Contribution):number|undefined{
 const current=account.initialDepositBase;
 if(contribution.capitalAlreadyIncluded===true||!positive(current)||!positive(contribution.amountBase))return current;
 const recorded=contribution.recordedAt??contribution.date;
 if(contribution.capitalBasisRevision!==undefined){if(contribution.capitalBasisRevision!==(account.capitalBasisRevision??0))return current;}
 else if(positive(account.capitalBasisUpdatedAt)&&recorded<=account.capitalBasisUpdatedAt)return current;
 if(current+0.005<contribution.amountBase)return current;
 return Math.max(0,round(current-contribution.amountBase));
}
