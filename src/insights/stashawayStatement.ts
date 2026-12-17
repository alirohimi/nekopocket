import type { StatementAnchor, StashAwayMonthSummary } from '../domain/types';
type Attempt =
  | { ok: true; anchor: StatementAnchor; statementUsdMyr: number; monthSummary?: StashAwayMonthSummary }
  | { ok: false; reason: 'unsupported-layout' | 'ambiguous-portfolio' | 'unreconciled' };

const NUM = '(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\\.[0-9]+)?';
const USD = `-?\\$\\s*${NUM}`;
const MYR = `-?RM\\s*${NUM}`;
const columns = (money: string) => `((?:${money}|-)(?:\\s+(?:${money}|-)){3}\\s+(${money}))`;
const summaryRow = new RegExp(`^(.+?)\\s+${columns(MYR)}$`);
const cashOrTotalRow = new RegExp(`^(Cash USD|Total)\\s+${columns(USD)}$`);
const holdingRow = new RegExp(
  `^(.+?)\\s+${columns(USD)}\\s*[+-]?${NUM}%\\s+(${NUM})(?:\\s+(\\([A-Z0-9.\\-]{1,18}\\)))?$`,
);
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

/** Only offer portfolios that reconcile both PDF tables. No fuzzy name guesses. */
export function discoverStashAwayStatementPreviews(text: string): DiscoveredStatement[] {
  if (text.length > 500_000) return [];
  const lines = statementLines(text);
  const first = lines.findIndex(line => /^PORTFOLIO SUMMARY\s*\//i.test(line));
  const details = lines.findIndex(line => /^PORTFOLIO DETAILS\s*\//i.test(line));
  if (first < 0 || details <= first) return [];
  const names = lines.slice(first, details).flatMap(line => {
    const row = line.match(summaryRow);
    return row && row[1].length <= 160 ? [row[1]] : [];
  });
  if (names.length > 40) return [];
  return [...new Set(names)].flatMap(portfolioName => {
    const data = parseStashAwayMonthlyStatement(text, portfolioName);
    return data.ok ? [{ ...data, portfolioName }] : [];
  });
}


/** Local parser for reviewed USD investment portfolios in the MY monthly layout.
 * A result is only a preview: callers must request confirmation before save.
 * No personal statement text, identifiers, or assumptions about account names
 * are embedded in the implementation. Other layouts fail closed.
 */
export function parseStashAwayMonthlyStatement(text: string, portfolioName: string): Attempt {
  if (!normalized(portfolioName) || text.length > 500_000) return badLayout;
  const lines = statementLines(text);
  const summaryStart = lines.findIndex(line => /^PORTFOLIO SUMMARY\s*\//i.test(line));
  const detailsStart = lines.findIndex(line => /^PORTFOLIO DETAILS\s*\//i.test(line));
  if (summaryStart < 0 || detailsStart <= summaryStart) return badLayout;

  const summary = lines.slice(summaryStart, detailsStart);
  if (!summary.some(line => /^Reporting Currency:\s*MYR$/i.test(line))) return badLayout;
  const fxLines = summary.flatMap(line => {
    const match = line.match(/^Closing balance is based on closing rates of security prices and exchange rates as of (\d{1,2}) ([A-Za-z]{3}) (\d{4})\s*\(1 USD = ([0-9]+(?:\.[0-9]{1,8})?) MYR\)\.?$/i);
    return match ? [match] : [];
  });
  if (fxLines.length !== 1) return badLayout;
  const [, day, month, year, rateText] = fxLines[0];
  const monthNumber = months.indexOf(month.toLowerCase()) + 1;
  const asOf = `${year}-${String(monthNumber).padStart(2, '0')}-${day.padStart(2, '0')}`;
  const t = new Date(`${asOf}T00:00:00Z`);
  const statementUsdMyr = number(rateText);
  if (!monthNumber || !Number.isFinite(t.getTime()) || t.toISOString().slice(0, 10) !== asOf ||
      !Number.isFinite(statementUsdMyr) || statementUsdMyr <= 0) return badLayout;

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
  const headings = lines.flatMap((line, index) =>
    index > detailsStart && sameName(line, portfolioName) && /^Reporting Currency:\s*USD$/i.test(lines[index + 1] ?? '')
      ? [index] : [],
  );
  if (headings.length !== 1) return ambiguous;
  const start = headings[0];
  const header = lines.findIndex((line, index) => index > start &&
    index <= start + 9 && /Opening Balance.*Bought.*Sold.*Closing Balance/i.test(line));
  if (header < 0 || !/units/i.test(lines.slice(header, header + 5).join(' '))) return badLayout;

  const holdings: Array<{ securityId: string; currency: 'USD'; units: number }> = [];
  const cash: Array<{ currency: 'USD'; amount: number }> = [];
  let detailsTotal: number | undefined;
  let sum = 0;
  for (let i = header + 1; i < lines.length && i < header + 100; i++) {
    const line = lines[i];
    if (/^(PORTFOLIO|TRANSACTIONS|Reporting Currency:)/i.test(line)) return badLayout;
    if (!line.includes('$')) continue;
    const cashOrTotal = line.match(cashOrTotalRow);
    if (cashOrTotal) {
      const value = number(cashOrTotal[3]);
      if (!Number.isFinite(value) || value < 0) return badLayout;
      if (cashOrTotal[1] === 'Total') { detailsTotal = value; break; }
      if (cash.length) return badLayout;
      cash.push({ currency: 'USD', amount: value });
      sum += value;
      continue;
    }
    const holding = line.match(holdingRow);
    if (!holding) return badLayout;
    const tickerOnNextLine = lines[i + 1]?.match(standaloneTicker);
    const ticker = (holding[5]?.match(standaloneTicker) ?? holding[1].match(trailingTicker) ?? tickerOnNextLine)?.[1];
    const units = number(holding[4]);
    const value = number(holding[3]);
    if (!ticker || !Number.isFinite(units) || units <= 0 || !Number.isFinite(value) || value < 0 ||
      holdings.some(h => h.securityId === ticker)) return badLayout;
    holdings.push({ securityId: ticker, currency: 'USD', units });
    sum += value;
  }

  if (detailsTotal == null || (!holdings.length && !cash.length)) return badLayout;
  const rowRoundingUsd = 0.005 * (holdings.length + cash.length + 1) + 1e-8;
  const printedRatePrecision = rateText.split('.')[1]?.length ?? 0;
  // The printed FX rate is rounded; tolerate only the rounding implied by the document.
  const myrDisplayTolerance = detailsTotal * 0.5 * 10 ** -printedRatePrecision + 0.005 * statementUsdMyr + 0.005 + 1e-8;
  if (Math.abs(sum - detailsTotal) > rowRoundingUsd ||
      Math.abs(detailsTotal * statementUsdMyr - closingMyr) > myrDisplayTolerance) return unreconciled;

  return { ok: true, anchor: { asOf, verifiedMyr: closingMyr, holdings, cash }, statementUsdMyr, ...(monthSummary ? { monthSummary } : {}) };
}
