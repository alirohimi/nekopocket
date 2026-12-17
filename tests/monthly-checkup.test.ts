import { describe, expect, it } from 'vitest';
import { monthlyCheckup } from '../src/insights/monthlyCheckup';
import type { InvestmentAccount } from '../src/domain/types';
import type { ValuationProvenance } from '../src/insights/portfolioStatementValue';

const account = (id: string, isSubView = false): InvestmentAccount => ({
  id, platformName: id, accountType: 'robo', baseCurrencyValue: 12345, lastUpdated: 100, isSubView,
});
const mark = (a: InvestmentAccount, source: ValuationProvenance['source'], asOf = '2026-12-15',
  stale = false, valueBase = 120) => ({ account: a, valueBase, provenance: { source, asOf, stale } });

describe('monthly investment checkup', () => {
  it('identifies separate broker, market and user-entered sources without changing their values', () => {
    const list = ['Statement portfolio','Market portfolio','User-entered portfolio'].map(name => account(name));
    const items = monthlyCheckup(list, [
      mark(list[0], 'broker-statement', '2026-12-15', false, 121),
      mark(list[1], 'market-estimate', '2026-12-14', false, 122),
      mark(list[2], 'manual', '2026-12-13', false, 123),
    ]);
    expect(items).toMatchObject([
      { id: list[0].id, state: 'statement', valueBase: 121, asOf: '2026-12-15' },
      { id: list[1].id, state: 'estimate', valueBase: 122, asOf: '2026-12-14' },
      { id: list[2].id, state: 'manual', valueBase: 123, asOf: '2026-12-13' },
    ]);
  });

  it('sorts entries needing review first and preserves the source of an older broker statement', () => {
    const latest = account('Latest');
    const older = account('Older statement');
    const tracks = account('Tracked account');
    expect(monthlyCheckup([latest,older,tracks], [
      mark(latest,'market-estimate'),
      mark(older,'broker-statement','2026-11-30',true,369),
      mark(tracks,'tracked','2026-11-30',true,195),
    ])).toMatchObject([
      {id:older.id,state:'review',source:'broker-statement',asOf:'2026-11-30',valueBase:369},
      {id:tracks.id,state:'review',source:'tracked',valueBase:195},
      {id:latest.id,state:'estimate'},
    ]);
  });

  it('does not read unverified account fields as balances and labels included slices', () => {
    const absent = account('No valuation');
    const invalid = account('Invalid valuation');
    const slice = account('Account slice',true);
    const zero = account('Legit zero');
    expect(monthlyCheckup([absent,invalid,slice,zero], [
      mark(invalid,'broker-statement','2026-12-15', false, NaN),
      mark(slice,'tracked','',false,0),
      mark(zero,'broker-statement','2026-12-15',false,0),
      mark(account('Other vault'),'broker-statement'),
    ])).toMatchObject([
      {id:absent.id,state:'review',valueBase:null,source:null,asOf:null},
      {id:invalid.id,state:'review',valueBase:null},
      {id:slice.id,state:'review',valueBase:null,isSubView:true},
      {id:zero.id,state:'statement',valueBase:0},
    ]);
  });
});
