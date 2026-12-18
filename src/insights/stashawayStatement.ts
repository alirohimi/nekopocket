import type { StatementAnchor, StashAwayMonthSummary } from '../domain/types';
type DetailCurrency = 'USD' | 'MYR';
const isSupportedCurrency = (code: string): code is DetailCurrency => code === 'USD' || code === 'MYR';
const reportingCurrency = (line?: string) => line?.match(/^Reporting Currency:\s*([A-Z]{3})$/i)?.[1]?.toUpperCase();
type Attempt =
  | { ok: true; anchor: StatementAnchor; statementUsdMyr: number | null; monthSummary?: StashAwayMonthSummary }
  | { ok: false; reason: 'unsupported-layout' | 'ambiguous-portfolio' | 'unreconciled' | 'unsupported-currency' | 'missing-details' };

const NUM = '(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\\.[0-9]+)?';
const USD = `-?\\$\\s*${NUM}`;
const MYR = `-?RM\\s*${NUM}`;
const columns = (money: string) => `((?:${money}|-)(?:\\s+(?:${money}|-)){3}\\s+(${money}))`;
const summaryRow = new RegExp(`^(.+?)\\s+${columns(MYR)}$`);
const standaloneTicker = /^\(([A-Z0-9.\-]{1,18})\)$/;
const trailingTicker = /\(([A-Z0-9.\-]{1,18})\)$/;
const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const number = (value: string) => Number(value.replace(/RM|[$,\s]/g, ''));
const monthlyHeader = /^Opening Balance Cashflow Total Returns Fees Closing Balance \(0?1 ([A-Za-z]{3}) (\d{4})\) \(Deposits - Withdrawals\) \(Incl\. Dividends\) \(Previous Month\) \((\d{1,2}) ([A-Za-z]{3}) (\d{4})\)$/i;
const summaryMoney = new RegExp(`${MYR}|-`, 'g');
const monthlyCents = (v: string) => {
  if (v === '-' || /\.\d{3,}$/.test(v)) return null;
  const cents = Math.round(number(v) * 100);
  return Number.isSafeInteger(cents) && Math.abs(cents) <= 1_000_000_000_000 ? cents : null;
};

function readMonthSummary(header: string, row: string, asOf: string): StashAwayMonthSummary | undefined {
  const match = header.match(monthlyHeader);
  if (!match) return;
  const [, startMonth, startYear, endDay, endMonth, endYear] = match;
  const month = months.indexOf(endMonth.toLowerCase()) + 1;
  if (!month || startMonth.toLowerCase() !== endMonth.toLowerCase() || startYear !== endYear) return;
  const monthKey = `${endYear}-${String(month).padStart(2, '0')}`;
  if (asOf.slice(0, 7) !== monthKey || Number(endDay) !== new Date(Date.UTC(Number(endYear), month, 0)).getUTCDate()) return;
  const amounts = row.match(summaryMoney);
  if (amounts?.length !== 5) return;
  const [openingMyrCents, netCashFlowMyrCents, returnMyrCents, printedFee, closingMyrCents] = amounts.map(monthlyCents);
  if (openingMyrCents == null || closingMyrCents == null || openingMyrCents < 0 || closingMyrCents < 0) return;
  return { month: monthKey, openingMyrCents, closingMyrCents, netCashFlowMyrCents, returnMyrCents,
    feesMyrCents: printedFee != null && printedFee <= 0 ? printedFee : null };
}
const normalized = (value: string) => value.replace(/\s+/g, ' ').trim();
const sameName = (a: string, b: string) => normalized(a).toLowerCase() === normalized(b).toLowerCase();
const badLayout: Attempt = { ok: false, reason: 'unsupported-layout' };
const ambiguous: Attempt = { ok: false, reason: 'ambiguous-portfolio' };
const unreconciled: Attempt = { ok: false, reason: 'unreconciled' };
const statementLines = (text: string) => text.split(/\r?\n/).map(normalized)
  .filter(line => !!line && !/^<PARSED TEXT FOR PAGE:/i.test(line));

export type DiscoveredStatement = Extract<Attempt, { ok: true }> & { portfolioName: string };

export type StatementSkipReason = Extract<Attempt, { ok: false }>['reason'] |
  'missing-summary';

export type SkippedStatement = { portfolioName: string; reason: StatementSkipReason };
export type StatementInspection = { ready: DiscoveredStatement[]; skipped: SkippedStatement[] };

/** Show safely reconciled portfolios and explain why other detected portfolios were skipped. */
export function inspectStashAwayStatement(text: string): StatementInspection {
  const result: StatementInspection = { ready: [], skipped: [] };
  if (text.length > 500_000) return result;
  const lines = statementLines(text);
  const first = lines.findIndex(line => /^PORTFOLIO SUMMARY\s*\//i.test(line));
  const details = lines.findIndex(line => /^PORTFOLIO DETAILS\s*\//i.test(line));
  if (first < 0 || (details >= 0 && details <= first)) return result;
  const end = lines.findIndex((line, index) => index > first && /^TRANSACTIONS\s*\//i.test(line));
  const summaryEnd = details >= 0 ? details : end;
  const names = lines.slice(first, summaryEnd === -1 ? undefined : summaryEnd).flatMap(line => {
    const row = line.match(summaryRow);
    return row && row[1].length <= 160 ? [row[1]] : [];
  });
  if (names.length > 40) return result;
  const detailLines = details < 0 ? [] : lines.slice(details + 1, end === -1 ? undefined : end);
  const currencies = new Map<string, string[]>();
  const extraNames = new Map<string, string>();
  for (let i = 0; i + 1 < detailLines.length; i++) {
    const name = detailLines[i];
    const currency = reportingCurrency(detailLines[i + 1]);
    if (!currency || name.length > 160 || !/[\p{L}]/u.test(name) || /^(?:PORTFOLIO (?:DETAILS|SUMMARY)\b|TRANSACTIONS\b|Reporting Currency:)/i.test(name)) continue;
    const key = name.toLowerCase();
    const found = currencies.get(key) ?? [];
    if (found.length < 2) currencies.set(key, [...found, currency]);
    // Only show detail-only names if a balance table follows the heading.
    const following = detailLines.slice(i + 2, i + 8);
    const nextSection = following.findIndex(line => /^(?:PORTFOLIO (?:DETAILS|SUMMARY)\b|Reporting Currency:)/i.test(line));
    const tableHeading = following.slice(0, nextSection === -1 ? undefined : nextSection);
    if (tableHeading.some(line => /^Opening Balance\b.*Closing Balance/i.test(line))) {
      if (!extraNames.has(key)) extraNames.set(key, name);
    }
  }
  const seen = new Set<string>();
  for (const portfolioName of names) {
    const key = portfolioName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const data = parseStashAwayMonthlyStatement(text, portfolioName);
    if (data.ok) {
      result.ready.push({ ...data, portfolioName });
    } else {
      result.skipped.push({ portfolioName, reason: data.reason });
    }
  }
  // A noisy or unrecognized details section cannot displace the verified summaries.
  if (extraNames.size <= 40) {
    for (const [key, portfolioName] of extraNames) {
      if (seen.has(key)) continue;
      const detailCurrencies = currencies.get(key);
      const reason = detailCurrencies?.length === 1 && !isSupportedCurrency(detailCurrencies[0]) ? 'unsupported-currency' : 'missing-summary';
      result.skipped.push({ portfolioName, reason });
    }
  }
  return result;
}

/** Only offer portfolios that reconcile both PDF tables. No fuzzy name guesses. */
export function discoverStashAwayStatementPreviews(text: string): DiscoveredStatement[] {
  return inspectStashAwayStatement(text).ready;
}

/** Local parser for reconciled investment and cash holdings in the MY monthly layout.
 * A result is only a preview: callers must request confirmation before save.
 * No personal statement text, identifiers, or assumptions about account names
 * are embedded in the implementation. Other layouts fail closed.
 */
export function parseStashAwayMonthlyStatement(text: string, portfolioName: string): Attempt {
  if (!normalized(portfolioName) || text.length > 500_000) return badLayout;
  const lines = statementLines(text);
  const summaryStart = lines.findIndex(line => /^PORTFOLIO SUMMARY\s*\//i.test(line));
  const detailsStart = lines.findIndex(line => /^PORTFOLIO DETAILS\s*\//i.test(line));
  if (summaryStart < 0 || (detailsStart >= 0 && detailsStart <= summaryStart)) return badLayout;

  const firstTransactions = lines.findIndex((line, i) => i > summaryStart && /^TRANSACTIONS\s*\//i.test(line));
  const summaryEnd = detailsStart >= 0 ? detailsStart : firstTransactions;
  const summary = lines.slice(summaryStart, summaryEnd === -1 ? undefined : summaryEnd);
  if (!summary.some(line => /^Reporting Currency:\s*MYR$/i.test(line))) return badLayout;
  const fxLines = summary.flatMap(line => {
    const match = line.match(/^Closing balance is based on closing rates of security prices and exchange rates as of (\d{1,2}) ([A-Za-z]{3}) (\d{4})(?:\s*\(1 USD = ([0-9]+(?:\.[0-9]{1,8})?) MYR\))?\.?$/i);
    return match ? [match] : [];
  });
  if (fxLines.length !== 1) return badLayout;
  const [, day, month, year, rateText] = fxLines[0];
  const monthNumber = months.indexOf(month.toLowerCase()) + 1;
  const asOf = `${year}-${String(monthNumber).padStart(2, '0')}-${day.padStart(2, '0')}`;
  const t = new Date(`${asOf}T00:00:00Z`);
  const statementUsdMyr = rateText === undefined ? null : number(rateText);
  if (!monthNumber || !Number.isFinite(t.getTime()) || t.toISOString().slice(0, 10) !== asOf ||
      (statementUsdMyr !== null && (!Number.isFinite(statementUsdMyr) || statementUsdMyr <= 0))) return badLayout;

  const summaryRows = summary.flatMap((line, index) => {
    const match = line.match(summaryRow);
    return match && sameName(match[1], portfolioName) ? [{ index, columns: match[2], closingMyr: number(match[3]) }] : [];
  });
  if (summaryRows.length !== 1 || !Number.isFinite(summaryRows[0].closingMyr) || summaryRows[0].closingMyr < 0) return ambiguous;

  const { index, columns: summaryColumns, closingMyr } = summaryRows[0];
  const headerIndex = summary.findIndex(line => /^Opening Balance Cashflow\b/i.test(line));
  // The header also applies to subsequent portfolio rows in the summary table.
  const monthHeader = headerIndex >= 0 && headerIndex + 1 < index ? summary.slice(headerIndex, headerIndex + 2).join(' ') : '';
  const monthSummary = readMonthSummary(monthHeader, summaryColumns, asOf);
  const reportOnly = (otherwise: Attempt): Attempt => monthSummary
    ? { ok: true, anchor: { asOf, verifiedMyr: closingMyr, holdings: [], cash: [], statementOnly: true }, statementUsdMyr, monthSummary }
    : otherwise;
  const transactions = lines.findIndex((line, i) => i > detailsStart && /^TRANSACTIONS\s*\//i.test(line));
  const details = detailsStart < 0 ? [] : lines.slice(detailsStart + 1, transactions === -1 ? undefined : transactions);
  const headings = details.flatMap((line, i) => {
    const currency = reportingCurrency(details[i + 1]);
    return sameName(line, portfolioName) && currency ? [{ i, currency }] : [];
  });
  if (!headings.length) return reportOnly({ ok: false, reason: 'missing-details' });
  if (headings.length !== 1) return ambiguous;
  const { i: start, currency } = headings[0];
  if (!isSupportedCurrency(currency)) return reportOnly({ ok: false, reason: 'unsupported-currency' });
  const rateToMyr = currency === 'MYR' ? 1 : statementUsdMyr;
  if (rateToMyr === null) return badLayout;

  const nextCurrency = details.findIndex((line, i) => i > start + 1 && !!reportingCurrency(line));
  const section = details.slice(start + 2, nextCurrency === -1 ? undefined : nextCurrency - 1);
  const money = currency === 'MYR' ? MYR : USD;
  const isMoney = new RegExp(money);
  const roundedToMyrTolerance = (amount: number) => currency === 'MYR' ? 0.005 + 1e-8 :
    amount * 0.5 * 10 ** -(rateText?.split('.')[1]?.length ?? 0) + 0.005 * rateToMyr + 0.005 + 1e-8;
  const result = (holdings: StatementAnchor['holdings'], cash: StatementAnchor['cash'], noDailyEstimate?: true): Attempt =>
    ({ ok: true, anchor: { asOf, verifiedMyr: closingMyr, holdings, cash, ...(noDailyEstimate ? { noDailyEstimate } : {}) }, statementUsdMyr, ...(monthSummary ? { monthSummary } : {}) });

  const cashHeading = section.slice(0, 8).findIndex(line => /^Opening Balance Deposits Withdrawals Closing Balance$/i.test(line));
  if (cashHeading >= 0) {
    const cashRow = new RegExp(`^Cash(?: ${currency})?\\s+(?:${money}|-)(?:\\s+(?:${money}|-)){2}\\s+(${money})$`, 'i');
    const values = section.slice(cashHeading + 1).filter(line => /\$|RM\s*\d/i.test(line));
    const match = values.length === 1 ? values[0].match(cashRow) : null;
    if (!match) return badLayout;
    const value = number(match[1]);
    if (!Number.isFinite(value) || value < 0) return badLayout;
    if (Math.abs(value * rateToMyr - closingMyr) > roundedToMyrTolerance(value)) return unreconciled;
    return result([], [{ currency, amount: value }], true);
  }

  const header = section.slice(0, 8).findIndex(line => /Opening Balance.*Bought.*Sold.*Closing Balance/i.test(line));
  if (header < 0) return reportOnly(badLayout);
  if (!/units/i.test(section.slice(header, header + 5).join(' '))) return badLayout;
  const cashOrTotalRow = new RegExp(`^(Cash(?: ${currency})?|Total)\\s+${columns(money)}$`);
  const holdingRow = new RegExp(
    `^(.+?)\\s+${columns(money)}\\s*[+-]?${NUM}%\\s+(${NUM})(?:\\s+(\\([A-Z0-9.\\-]{1,18}\\)))?$`,
  );
  const holdings: Array<{ securityId: string; currency: DetailCurrency; units: number }> = [];
  const cash: Array<{ currency: DetailCurrency; amount: number }> = [];
  let detailsTotal: number | undefined;
  let sum = 0;
  for (let i = header + 1; i < section.length && i < header + 100; i++) {
    const line = section[i];
    if (/^(PORTFOLIO|TRANSACTIONS|Reporting Currency:)/i.test(line)) return badLayout;
    if (!isMoney.test(line)) {
      if (/\$|RM\s*\d/i.test(line)) return badLayout;
      continue;
    }
    const cashOrTotal = line.match(cashOrTotalRow);
    if (cashOrTotal) {
      const value = number(cashOrTotal[3]);
      if (!Number.isFinite(value) || value < 0) return badLayout;
      if (cashOrTotal[1] === 'Total') { detailsTotal = value; break; }
      if (cash.length) return badLayout;
      cash.push({ currency, amount: value });
      sum += value;
      continue;
    }
    const holding = line.match(holdingRow);
    if (!holding) return badLayout;
    const tickerOnNextLine = section[i + 1]?.match(standaloneTicker);
    const ticker = (holding[5]?.match(standaloneTicker) ?? holding[1].match(trailingTicker) ?? tickerOnNextLine)?.[1];
    const units = number(holding[4]);
    const value = number(holding[3]);
    if (!ticker || !Number.isFinite(units) || units <= 0 || !Number.isFinite(value) || value < 0 ||
      holdings.some(h => h.securityId === ticker)) return badLayout;
    holdings.push({ securityId: ticker, currency, units });
    sum += value;
  }

  if (detailsTotal == null || (!holdings.length && !cash.length)) return badLayout;
  const rowRounding = 0.005 * (holdings.length + cash.length + 1) + 1e-8;
  if (Math.abs(sum - detailsTotal) > rowRounding ||
      Math.abs(detailsTotal * rateToMyr - closingMyr) > roundedToMyrTolerance(detailsTotal)) return unreconciled;

  return result(holdings, cash);
}
