import { expect, it } from 'vitest';
import type { Expense } from '../src/domain/types';
import { answerLocalSpend } from '../src/ai/localSpend';

const date=(month:number,day:number,hour=12)=>new Date(2026,month-1,day,hour).getTime();
const now=date(12,21,23);
const row=(amount:number,timestamp:number,overrides:Partial<Expense>={}):Expense=>({
 id:String(timestamp),originalAmount:amount,originalCurrency:'MYR',baseAmount:amount,baseCurrency:'MYR',
 fxRate:1,category:'Food',aiTier:'dictionary',merchant:'Sample',timestamp,paymentMethod:'cash',source:'manual',...overrides,
});

it('answers the reported question with the highest daily total, not the biggest charge',()=>{
 const rows=[row(15,date(11,12)),row(20,date(11,12,13)),row(30,date(12,20)),row(900,date(11,12,14),{category:'Income'}),row(800,date(12,22))];
 const answer=answerLocalSpend('Berapa expenses saya terbesar dalam sehari?',rows,'MYR',now);
 expect(answer).toContain('35,00');
 expect(answer).toContain('12 Nov 2026');
 expect(answer).toContain('2 transaksi');
});

it('honors the requested month and does not add different currencies without a saved rate',()=>{
 const rows=[row(900,date(11,18)),row(12,date(12,12)),row(75,date(12,14),{baseCurrency:'USD',originalCurrency:'USD'})];
 const answer=answerLocalSpend('What was my highest daily spending this month?',rows,'MYR',now);
 expect(answer).toContain('12.00');
 expect(answer).toContain('Dec 12, 2026');
 expect(answer).toContain('1 transaction not included');
});

it('supports tracked spend totals and declines generic advice or unsupported time periods locally',()=>{
 expect(answerLocalSpend('Berapa total pengeluaran saya hari ini?', [row(22,date(12,21)),row(70,date(12,20))],'MYR',now)).toContain('22,00');
 expect(answerLocalSpend('What is the best budgeting method?',[],'MYR',now)).toBeNull();
 expect(answerLocalSpend('Berapa pengeluaran harian terbesar saya tahun 2025?',[],'MYR',now)).toContain('periode');
 expect(answerLocalSpend('How much was my highest daily spend?',[],'MYR',now)).toContain('No spending');
});

import { answerVaultQuestion } from '../src/ai/localVaultAnswers';
it('uses the same saved investment value as the app rather than computing from model guesses',()=>{
 const data={expenses:[],prefs:{baseCurrency:'MYR'},portfolio:null,
  valuation:{totalValueBase:1234,accounts:[]}} as unknown as Parameters<typeof answerVaultQuestion>[1];
 expect(answerVaultQuestion('Berapa nilai portofolio saya?',data,now)).toMatch(/1\.234,00/);
 expect(answerVaultQuestion('Should I sell my portfolio?',data,now)).toBeNull();
});

it('answers only supported fact questions and reports missing data as missing',()=>{
 const data={expenses:[],prefs:{baseCurrency:'MYR'},portfolio:null} as unknown as Parameters<typeof answerVaultQuestion>[1];
 expect(answerVaultQuestion('How much debt do I have?',data,now)).toContain('No debts');
 expect(answerVaultQuestion('What is my portfolio allocation?',data,now)).toContain('No allocation');
 expect(answerVaultQuestion('What is my actual income according to this screenshot?',data,now)).toBeNull();
});

import { answerVaultTool } from '../src/ai/localVaultAnswers';
it('executes one validated lookup locally and rejects account selectors and write tools',()=>{
 const data={expenses:[row(18,date(12,19)),row(90,date(11,22))],prefs:{baseCurrency:'MYR'},portfolio:null} as unknown as Parameters<typeof answerVaultTool>[2];
 const lookup={name:'read_vault_fact',args:{metric:'highest_daily_spend',period:'this_month'}};
 expect(answerVaultTool(lookup,'Tanggal mana uang saya keluar paling banyak?',data,now)).toMatch(/18,00/);
 expect(answerVaultTool({...lookup,args:{...lookup.args,accountId:'different'}},'saya',data,now)).toBeNull();
 expect(answerVaultTool({...lookup,name:'delete_expense'},'saya',data,now)).toBeNull();
 expect(answerVaultTool({...lookup,args:{...lookup.args,period:'unsupported'}},'saya',data,now)).toContain('periode');
});

it('answers the exact lowest follow-up locally in the same thread and period',()=>{
 const data={expenses:[row(8,date(11,5)),row(7,date(11,5,13)),row(28,date(11,12)),row(2,date(12,20)),row(1,date(11,7),{category:'Income'})],prefs:{baseCurrency:'MYR'},portfolio:null} as unknown as Parameters<typeof answerVaultQuestion>[1];
 const history=[{role:'user',text:'Berapa expenses saya terbesar dalam sehari bulan lalu?'},{role:'coach',text:'Some private prior answer'}] as const;
 const answer=answerVaultQuestion('Paling dikit?',data,now,history);
 expect(answer).toContain('bulan lalu');
 expect(answer).toContain('15,00');
 expect(answer).toContain('5 Nov 2026');
 expect(answer).toContain('hari yang ada transaksi pengeluaran');
 expect(answer).not.toContain('Some private prior answer');
 const retried=[...history,{role:'user',text:'Paling dikit?'},{role:'coach',text:'I can only help with finance questions.'}] as const;
 expect(answerVaultQuestion('Paling dikit?',data,now,retried)).toBe(answer);
 expect(answerVaultQuestion('Paling dikit bulan ini?',data,now,history)).toContain('2,00');
});

it('supports standalone lowest questions and never borrows context across unrelated turns',()=>{
 const data={expenses:[row(8,date(11,5)),row(20,date(11,12))],prefs:{baseCurrency:'MYR'},portfolio:null} as unknown as Parameters<typeof answerVaultQuestion>[1];
 expect(answerVaultQuestion('Berapa pengeluaran harian terkecil saya?',data,now)).toContain('8,00');
 expect(answerVaultQuestion('Paling dikit?',data,now)).toMatch(/maksud/i);
 const history=[{role:'user',text:'Berapa pengeluaran harian terbesar saya?'},{role:'user',text:'Berapa total utang saya?'}] as const;
 expect(answerVaultQuestion('Paling dikit?',data,now,history)).toMatch(/maksud/i);
});

it('reads EXP as expenses in personal finance context, but not game experience',()=>{
 const data={expenses:[row(24,date(12,10)),row(80,date(11,10))],prefs:{baseCurrency:'MYR'},portfolio:null} as unknown as Parameters<typeof answerVaultQuestion>[1];
 const answer=answerVaultQuestion('Tolong cek E-X-P saya',data,now);
 expect(answer).toContain('bulan ini');
 expect(answer).toContain('24,00');
 expect(answerVaultQuestion('Cek EXP saya bulan lalu',data,now)).toContain('80,00');
 expect(answerVaultQuestion('How do I farm EXP in this game?',data,now)).toBeNull();
});



it('searches merchant/category in the active ledger, without showing private note fields',()=>{
 const data={expenses:[row(36,date(11,18),{merchant:'GrabFood',note:'private memo',receiptText:'private receipt'}),row(15,date(12,8),{merchant:'GrabFood'}),row(99,date(11,19),{merchant:'Unrelated'})],prefs:{baseCurrency:'MYR'},portfolio:null} as unknown as Parameters<typeof answerVaultQuestion>[1];
 const q='Cari transaksi GrabFood bulan lalu';
 const answer=answerVaultQuestion(q,data,now);
 expect(answer).toMatch(/GrabFood/);
 expect(answer).toContain('36,00');
 expect(answer).not.toMatch(/15,00|99,00|private memo|private receipt/);
 const lookup={name:'search_vault_activity',args:{query:'GrabFood',period:'last_month'}};
 expect(answerVaultTool(lookup,q,data,now)).toBe(answer);
 expect(answerVaultTool({...lookup,args:{...lookup.args,query:'Unrelated'}},q,data,now)).toBeNull();
 expect(answerVaultTool({...lookup,args:{...lookup.args,accountId:'other'}},q,data,now)).toBeNull();
});

it('uses a dated net-worth snapshot and the existing tracked budget engine',()=>{
 const data={prefs:{baseCurrency:'MYR'},expenses:[row(25,date(12,20))],portfolio:null,
  netWorthHistory:[{at:date(12,21),net:3000},{at:date(11,28),net:10},{at:date(12,24),net:9000}],
  budgets:[{id:'b',category:'Food',cap:100,period:'monthly',rollover:false,createdAt:date(12,1)}]} as unknown as Parameters<typeof answerVaultQuestion>[1];
 expect(answerVaultQuestion('Berapa kekayaan bersih saya?',data,now)).toMatch(/21 Des 2026.*3\.000,00/);
 expect(answerVaultQuestion('Berapa status anggaran saya?',data,now)).toMatch(/25,00.*100,00/);
 expect(answerVaultQuestion('Berapa dana darurat saya?',data,now)).toContain('Belum ada');
});

it('answers the reported combined health question from on-device facts without inventing missing income',()=>{
 const data={prefs:{baseCurrency:'MYR'},expenses:[row(500,date(12,10)),row(2000,date(11,10))],
  portfolio:{baseCurrency:'MYR',totalValueBase:9000,byAssetClass:[{assetClass:'etf',pct:85},{assetClass:'cash',pct:15}],uncounted:1,staleQuoteCount:0}} as unknown as Parameters<typeof answerVaultQuestion>[1];
 const q='Is my overall portofolio and expenses is healthy?';
 const answer=answerVaultQuestion(q,data,now);
 expect(answer).toContain('500.00');
 expect(answer).toContain('85%');
 expect(answer).toContain('No income is recorded');
 expect(answer).toContain('not enough to judge');
 expect(answer).not.toContain('2,000');
 expect(answerVaultQuestion('What is a healthy portfolio allocation?',data,now)).toBeNull();
});

it('retains the actual spending period across a long chain of supported follow-ups',()=>{
 const data={expenses:[row(18,date(11,5)),row(2,date(12,20))],prefs:{baseCurrency:'MYR'},portfolio:null} as unknown as Parameters<typeof answerVaultQuestion>[1];
 const h=[{role:'user',text:'Berapa expenses saya terbesar dalam sehari bulan lalu?'},{role:'coach',text:'Private answer'}];
 for(let i=0;i<16;i++)h.push({role:'user',text:'Paling dikit?'},{role:'coach',text:'Clarify'});
 const r=answerVaultQuestion('Paling dikit?',data,now,h);
 expect(r).toContain('bulan lalu');expect(r).toContain('18,00');expect(r).not.toContain('2,00');
});
