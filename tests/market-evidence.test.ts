import {describe,it,expect} from 'vitest';
import {parseBitcoinDaily,parseFredMacro,publicMarketBasket,shouldRefreshPublicEvidence} from '../src/insights/marketEvidence';
const now=Date.UTC(2027,0,1,12),day=86400000;
describe('public market evidence',()=>{
 it('only refreshes an active, visible panel at the bounded cadence',()=>{
  expect(shouldRefreshPublicEvidence(true,true,0,now)).toBe(true);
  expect(shouldRefreshPublicEvidence(false,true,0,now)).toBe(false);
  expect(shouldRefreshPublicEvidence(true,false,0,now)).toBe(false);
  expect(shouldRefreshPublicEvidence(true,true,now-60_000,now)).toBe(false);
  expect(shouldRefreshPublicEvidence(true,true,now-15*60_000,now)).toBe(true);
 });
 it('uses fixed public market basket independent of vault',()=>{
  expect(publicMarketBasket.assets.map(x=>x.symbol)).toEqual(['^GSPC','GLDM','BTC']);
  expect(JSON.stringify(publicMarketBasket)).not.toMatch(/accountId|balance|holdings/i);
 });
 it('drops only current incomplete UTC candle and preserves 365 completed observations',()=>{
  const prices=Array.from({length:366},(_,i)=>[Date.UTC(2027,0,1)-(365-i)*day,100+i]);prices.push([now-1000,1000]);
  const s=parseBitcoinDaily({prices},now);
  expect(s?.points.length).toBe(365);expect(s?.points[364].at).toBe(Date.UTC(2026,11,31));
  expect(parseBitcoinDaily({prices:prices.map(([t,p],i)=>[i===10?t+1:t,p])},now)).toBeNull();
 });
 it('handles missing, future and invalid macro observations without substituting zero',()=>{
  const csv='observation_date,T10Y3M,DFII10,DTWEXBGS,SAHMREALTIME\n2026-12-29,0.57,2.1,100,.\n2026-12-31,0.59,.,101,.\n2027-01-02,5,5,500,5\n';
  const rows=parseFredMacro(csv,now);
  expect(rows.find(x=>x.key==='T10Y3M')?.value).toBe(0.59);
  expect(rows.find(x=>x.key==='DFII10')?.value).toBe(2.1);
  expect(rows.find(x=>x.key==='SAHMREALTIME')).toBeUndefined();
 });
});

import {readFileSync} from 'node:fs';
import {yahooChartUrl} from '../src/services/marketData';
import {vi} from 'vitest';
it('uses build-time static Vite relay env rather than import.meta?.env that vanishes in minified browser builds',()=>{
 const src=readFileSync(new URL('../src/services/marketData.ts',import.meta.url),'utf8');
 expect(src).toMatch(/import\.meta\.env\.VITE_SUPABASE_URL/);
 expect(src).toMatch(/import\.meta\.env\.VITE_YAHOO_RELAY_URL/);
 vi.stubEnv('VITE_SUPABASE_URL','https://fixture.supabase.co');vi.stubEnv('VITE_YAHOO_RELAY_URL','');
 try{expect(yahooChartUrl('^GSPC')).toBe('https://fixture.functions.supabase.co/yahoo-quote?symbol=%5EGSPC');}finally{vi.unstubAllEnvs();}
});
