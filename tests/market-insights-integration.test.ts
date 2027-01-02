import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {isPortfolioSection} from '../src/navigation/portfolioTabs';
import {localVaultIntent,answerVaultQuestion} from '../src/ai/localVaultAnswers';
import {routeCoachMarket} from '../src/ai/coachMarketRouter';
import {renderToStaticMarkup} from 'react-dom/server';
import {createElement} from 'react';
import {MarketInsightsBody} from '../src/views/MarketInsightsPanel';
import type {MarketInsightsModel} from '../src/insights/marketInsights';
import type {CoachContext} from '../src/ai/coach';
const now=Date.UTC(2027,0,1,12);
describe('Market Insights integration',()=>{
 it('registers portfolio navigation and owner-only panel',()=>{
  expect(isPortfolioSection('market-insights')).toBe(true);
  const s=readFileSync(new URL('../src/views/InvestmentsView.tsx',import.meta.url),'utf8');
  expect(s).toContain('MarketInsightsPanel');expect(s).toMatch(/market-insights.*Market Insights/s);
 });
 it('uses local route even after an earlier BTC quote; closed pilot does not send private data',()=>{
  const q='Check market insights for my portfolio', h=[{role:'user',text:'What is the BTC price?'},{role:'coach',text:'BTC quote'}];
  const ctx={prefs:{baseCurrency:'MYR'},accounts:[],holdings:[],quotes:{},portfolio:null,expenses:[],categories:[],marketInsightsEnabled:true} as unknown as CoachContext;
  expect(localVaultIntent(q,h)).toBe('marketInsights');
  const a=answerVaultQuestion(q,ctx,now,h);
  expect(a).toContain('investable valuation is incomplete'.replace(/^i/,'I'));
  expect(routeCoachMarket(q,h,'MYR',a).kind).toBe('local');
  expect(answerVaultQuestion(q,{...ctx,marketInsightsEnabled:false},now,h)).toMatch(/owner pilot/i);
 });
 it('renders incomplete data without implying market direction or executing orders',()=>{
  const model:MarketInsightsModel={base:'MYR',totalBase:null,monthLoggedBase:4000,pendingBase:2000,reviewBase:2000,estimated:false,cards:[],targets:[],scenarioPct:null,warnings:[{kind:'reconcile',text:'Review contribution'}]};
  const html=renderToStaticMarkup(createElement(MarketInsightsBody,{model,onRefresh:()=>{},refreshing:false,publicSnapshot:{checkedAt:0,series:{},short:[],macro:[],unavailable:[]}}));
  expect(html).toContain('4,000.00');expect(html).toContain('Review contribution');expect(html).toContain('Full scenario unavailable');
  expect(html).not.toMatch(/buy now|sell now|guaranteed/i);
 });
});
