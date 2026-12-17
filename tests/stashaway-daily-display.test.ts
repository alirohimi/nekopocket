// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { StashAwayDailyEstimate } from '../src/components/StashAwayDailyEstimate';

const fixtures = vi.hoisted(()=>({load:vi.fn()}));
vi.mock('../src/services/stashawayMarket',async (importOriginal)=>{
  const original=await importOriginal<typeof import('../src/services/stashawayMarket')>();
  return {...original,getStashAwayMarket:fixtures.load};
});

afterEach(()=>{vi.useRealTimers(); vi.unstubAllGlobals(); fixtures.load.mockReset();});
const anchor={asOf:'2026-11-30',verifiedMyr:300,holdings:[{securityId:'GLDM',currency:'USD',units:1}],cash:[]};

it('shows a dated separate estimate and does not estimate unsupported assets',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-17T05:00:00Z'));
  fixtures.load.mockResolvedValue({prices:[{securityId:'GLDM',currency:'USD',close:70,asOf:'2026-12-16',kind:'closing-price'}],
    rates:[{currency:'USD',myrPerUnit:4.1,asOf:'2026-12-16'}]});
  const host=document.createElement('div'); document.body.append(host);
  const root=createRoot(host);
  try {
    await act(async()=>root.render(createElement(StashAwayDailyEstimate,{anchor})));
    expect(host.textContent).toMatch(/Daily estimate: MYR\s*287\.00/);
    expect(host.textContent).toContain('2026-12-16');
    expect(host.textContent).toContain('Assumes no changes');
    expect(host.textContent).not.toContain('300.00');
    await act(async()=>root.render(createElement(StashAwayDailyEstimate,{anchor:{...anchor,holdings:[{...anchor.holdings[0],securityId:'XYZ'}]}})));
    expect(host.textContent).toContain('Some holdings are not supported');
    expect(host.textContent).not.toContain('287.00');
    expect(fixtures.load).toHaveBeenCalledTimes(1);
  } finally {act(()=>root.unmount());host.remove();}
});
