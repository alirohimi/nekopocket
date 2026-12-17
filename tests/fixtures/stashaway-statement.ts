// Entirely synthetic: no account names, values or identifiers from an actual statement.
export const syntheticStatementText = `PORTFOLIO SUMMARY / NOV 2025
Investment Portfolios
Reporting Currency: MYR
Opening Balance Cashflow Total Returns Fees Closing Balance
(01 Nov 2025) (Deposits - Withdrawals) (Incl. Dividends) (Previous Month) (30 Nov 2025)
Team savings RM 350.00 RM 20.00 -RM 0.50 -RM 0.50 RM 369.00
Closing balance is based on closing rates of security prices and exchange rates as of 30 Nov 2025 (1 USD = 4.1000 MYR).
PORTFOLIO DETAILS / NOV 2025
Team savings
Reporting Currency: USD
Opening Balance Bought Sold Dividends Closing Balance Profit/Loss % Total
(Incl. Dividend) Entitlements Outstanding Units
Example Equity ETF $70.00 $10.00 - - $80.00 -0.10% 6.250000
(ABCD)
Cash USD $10.00 - - - $10.00
Total $80.00 - - - $90.00
4
TRANSACTIONS / NOV 2025
Team savings
Date Transaction Units Value Per Unit Total Value`;

// Make a tiny real text-layer PDF, with headings/details on separate pages.
export function makeSyntheticStatementPdf(text = syntheticStatementText): File {
  const split = text.indexOf('PORTFOLIO DETAILS');
  const pages = [text.slice(0, split).trim(), text.slice(split)];
  const escaped = (s: string) => s.replace(/[\\()]/g, '\\$&');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [4 0 R 6 0 R] /Count 2 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...pages.flatMap((page, index) => {
      // Use separately positioned lines to exercise PDF text reconstruction.
      const stream = 'BT /F1 9 Tf\n' + page.split('\n').map((line, i) => {
        const y = 760 - i * 20;
        return '1 0 0 1 32 ' + y + ' Tm (' + escaped(line) + ') Tj';
      }).join('\n') + '\nET';
      return [
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 850 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ' +
          (index * 2 + 5) + ' 0 R >>',
        '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
      ];
    }),
  ];
  let content = '%PDF-1.4\n';
  const xref = objects.map((object, i) => {
    const offset = content.length;
    content += (i + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return String(offset).padStart(10, '0') + ' 00000 n \n';
  });
  const xrefStart = content.length;
  content += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n' + xref.join('') +
    'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefStart + '\n%%EOF\n';
  return new File([content], 'synthetic-statement.pdf', { type: 'application/pdf' });
}

/** A text-extractable statement with a USD investment, an unsupported MYR
 * cash portfolio, a details-only cash product, and one mismatched USD total. */
export const syntheticMixedStatementText = syntheticStatementText
  .replace('Closing balance is based', `Sample MYR Cash RM 1.00 - - - RM 1.00
Sample Mismatched RM 350.00 RM 20.00 -RM 0.50 -RM 0.50 RM 370.00
Closing balance is based`)
  .replace('TRANSACTIONS / NOV 2025', `Sample MYR Cash
Reporting Currency: MYR
Opening Balance Deposits Withdrawals Closing Balance
Cash RM 1.00 - - RM 1.00
Sample Cash Yield
Reporting Currency: USD
Opening Balance Deposits Withdrawals Closing Balance
Cash $1.00 - - $1.00
Sample Mismatched
Reporting Currency: USD
Opening Balance Bought Sold Dividends Closing Balance Profit/Loss % Total
(Incl. Dividend) Entitlements Outstanding Units
Example Equity ETF $70.00 $10.00 - - $80.00 -0.10% 6.250000 (ABCD)
Cash USD $10.00 - - - $10.00
Total $80.00 - - - $90.00
TRANSACTIONS / NOV 2025`);
