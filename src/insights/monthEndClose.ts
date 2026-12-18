import type { InvestmentAccount, MonthCloseDraft, MonthCloseIssue, SavedMonthClose } from '../domain/types';
import { reconcileStashAwayMonth, validStashAwayMonthSummary } from './stashawayMonthlyReport';

const monthKey = /^\d{4}-(0[1-9]|1[0-2])$/;
const previousMonth = (month: string) => {
  const [y,m] = month.split('-').map(Number);
  return `${m===1 ? y-1 : y}-${String(m===1 ? 12 : m-1).padStart(2,'0')}`;
};
const closedMonth = (now: number) => previousMonth(new Date(now+8*3_600_000).toISOString().slice(0,7));
const eligible = (a: InvestmentAccount) => !a.isSubView && (a.accountType==='robo'||a.accountType==='cash') &&
  (!!a.stashAwayStatement || !!a.stashAwayReportPortfolioName || !!a.stashAwayMonthlyReports?.length ||
    /\bstash\s*away\b/i.test(a.platformName));
const reports = (a: InvestmentAccount) => Array.isArray(a.stashAwayMonthlyReports) ? a.stashAwayMonthlyReports.filter(validStashAwayMonthSummary) : [];

export function monthCloseOptions(accounts: readonly InvestmentAccount[], now=Date.now(), saved: readonly SavedMonthClose[] = []): string[] {
  const latest=closedMonth(now);
  return [...new Set([latest, ...accounts.filter(eligible).flatMap(a=>[...reports(a).map(r=>r.month), a.stashAwayStatement?.anchor.asOf.slice(0,7) ?? '']), ...saved.map(r=>r.month)])]
    .filter(m=>monthKey.test(m)&&m<=latest).sort().reverse().slice(0,24);
}

export function buildMonthClose(accounts: readonly InvestmentAccount[], month: string): MonthCloseDraft {
  if (!monthKey.test(month)) return {month,rows:[]};
  return { month, rows: accounts.filter(eligible).map(a=>{
    const available=reports(a);
    const sameMonth=available.filter(r=>r.month===month);
    const samePrevious=available.filter(r=>r.month===previousMonth(month));
    const name=a.platformName;
    const issues: MonthCloseIssue[]=[];
    let statement=null;
    let changeMyrCents=null;
    let unexplainedMyrCents=null;
    if (sameMonth.length===1) {
      const { openingMyrCents, closingMyrCents, netCashFlowMyrCents, returnMyrCents, feesMyrCents }=sameMonth[0];
      statement={month,openingMyrCents,closingMyrCents,netCashFlowMyrCents,returnMyrCents,feesMyrCents};
      ({changeMyrCents,unexplainedMyrCents}=reconcileStashAwayMonth(statement));
      if (samePrevious.length===1 && openingMyrCents!==samePrevious[0].closingMyrCents) issues.push('opening-gap');
      if (unexplainedMyrCents===null) issues.push('missing-breakdown');
      else if (Math.abs(unexplainedMyrCents)>2) issues.push('unexplained-difference');
    } else {
      const savedAnchor = a.stashAwayStatement?.anchor;
      if (sameMonth.length) issues.push('conflicting-statements');
      else if (savedAnchor?.asOf.slice(0,7) === month) issues.push('balance-only');
      else issues.push('missing-statement');
    }
    return {accountId:a.id,name,statement,changeMyrCents,unexplainedMyrCents,issues};
  }) };
}

export function saveMonthClose(
  saved: readonly SavedMonthClose[], accounts: readonly InvestmentAccount[], draft: MonthCloseDraft,
  acknowledgeExceptions: boolean, now: number,
): SavedMonthClose[] | null {
  if (!monthKey.test(draft.month) || draft.month>closedMonth(now)) return null;
  const current=buildMonthClose(accounts,draft.month);
  if (JSON.stringify(draft)!==JSON.stringify(current) || !current.rows.some(row=>row.statement)) return null;
  const reviewedWithExceptions=current.rows.some(row=>row.issues.length>0);
  if (reviewedWithExceptions && !acknowledgeExceptions) return null;
  const previous=saved.find(r=>r.month===draft.month);
  if (previous && JSON.stringify(previous.rows)===JSON.stringify(current.rows)) return null;
  const snapshot={...current,reviewedAt:now,reviewedWithExceptions};
  return [snapshot,...saved.filter(r=>r.month!==draft.month)].sort((a,b)=>b.month.localeCompare(a.month)).slice(0,24);
}
