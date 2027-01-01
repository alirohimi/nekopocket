import {it,expect,vi,describe} from 'vitest';
import {runHybridAgent,hybridEligible} from '../src/ai/hybridAgent';
import {routeCoachMarket} from '../src/ai/coachMarketRouter';
import {calculateOrderArtifact} from '../src/ai/orderArtifact';
import type {MarketPlan} from '../src/ai/marketConversation';
const initial='I want to buy btc for 1900 myr but i need price to set limit buy for this month contribution';
const follow='How to set buy limit on hata? How do i input each one of them?';
const at=Date.now();
const evidence=(plan:MarketPlan)=>[{asset:plan.assets[0],quote:{price:206786,currency:'MYR',source:'CoinGecko',url:'https://www.coingecko.com/en/coins/bitcoin',asOf:at,status:'recent' as const},history:{asOf:at,source:'CoinGecko',range7d:{low:198954.49,high:214448.35,observations:169,from:at-604800000,to:at}}}];
const req=(q:string,history:any[]=[])=>({question:q,history,base:'MYR',route:routeCoachMarket(q,history,'MYR',null)});
const tool=(purpose:string)=>({lookup:{name:'select_finance_task',args:{purpose}}});
describe('hybrid agent behavior',()=>{
 it('model selects operation, public evidence grounds narration, local ticket retains exact amount and follow-up does not reprice',async()=>{
  const plan=vi.fn().mockResolvedValueOnce(tool('entry')).mockResolvedValueOnce(tool('order_instructions'));
  const explain=vi.fn().mockResolvedValue({reply:'Open Spot trading and select Buy, then choose Limit. Enter the limit price and either total or asset quantity shown below.'});
  const market=vi.fn(async (plan:MarketPlan)=>({evidence:evidence(plan),artifact:calculateOrderArtifact(plan,evidence(plan)),text:'Exact verified table of prior limits'}));
  const first=await runHybridAgent({...req(initial),plan,explain,market});
  expect(first?.text).toBe('Exact verified table of prior limits');expect(first?.artifact?.rows[0].budget).toBe(950);
  const history=[{role:'user',text:initial},{role:'coach',source:'rules',text:first!.text,orderArtifact:first!.artifact}];
  const next=await runHybridAgent({...req(follow,history),plan,explain,market});
  expect(next?.text).toContain('Open Spot trading');expect(next?.text).toContain('0.00464052');expect(next?.text).toContain('1,900.00');expect(next?.text).not.toContain('Example limit order prices');
  expect(market).toHaveBeenCalledTimes(1);
  expect(plan.mock.calls).toEqual([[initial],[follow]]);
  expect(explain.mock.calls[0][1]).toEqual({purpose:'order_instructions',hasOrder:true,quotes:[],instrument:{symbol:'BTC',currency:'MYR'}});
  expect(explain).toHaveBeenCalledTimes(1);expect(JSON.stringify(explain.mock.calls.map(c=>c[1]))).not.toMatch(/:(1900|950|475)([,}])|budget|orderArtifact/);
 });
 it.each(['Why those three prices?','How many BTC would this buy?','Can you compare a limit and market order?'])('uses selected semantic purpose instead of lexical recalc: %s',async q=>{
  const r=req(initial);if(r.route.kind!=='market')throw Error('market');
  const artifact=calculateOrderArtifact(r.route.plan,evidence(r.route.plan));
  const history=[{role:'user',text:initial},{role:'coach',source:'rules',text:'previous plan',orderArtifact:artifact}];
  const market=vi.fn();
  const result=await runHybridAgent({...req(q,history),plan:vi.fn().mockResolvedValue(tool(q.startsWith('Why')?'order_explain':q.startsWith('How many')?'order_quantity':'order_compare')),explain:vi.fn().mockResolvedValue({reply:'A direct explanation of the requested topic.'}),market});
  expect(result?.text).toContain('A direct explanation');expect(market).not.toHaveBeenCalled();
 });
 it('offline or malformed provider still answers explicit instruction without a new price fetch',async()=>{
  const r=req(initial);if(r.route.kind!=='market')throw Error('market');
  const history=[{role:'user',text:initial},{role:'coach',source:'rules',text:'previous plan',orderArtifact:calculateOrderArtifact(r.route.plan,evidence(r.route.plan))}];
  const market=vi.fn();
  const result=await runHybridAgent({...req(follow,history),plan:vi.fn().mockRejectedValue(new Error('unavailable')),explain:vi.fn(),market});
  expect(result?.text).toMatch(/Spot.*Limit/s);expect(result?.text).toContain('0.00464052');expect(market).not.toHaveBeenCalled();
 });
 it('private allocation is not eligible; stale unrelated context does not authorize an order',async()=>{
  const route=routeCoachMarket('Check my monthly allocation',[],'MYR','private allocation');
  expect(hybridEligible(route,null)).toBe(false);
  const result=await runHybridAgent({...req('How do I input these?',[{role:'coach',source:'rules',text:'grocery budget'}]),plan:vi.fn().mockResolvedValue(tool('order_instructions')),explain:vi.fn().mockResolvedValue({reply:'Choose Limit.'}),market:vi.fn()});
  expect(result?.text).not.toContain('Your previous order inputs');
 });
 it('rejects numerical hallucination and unknown URLs in AI narration while retaining verified local data',async()=>{
  const explain=vi.fn().mockResolvedValue({reply:'Guaranteed BTC price MYR 123456 from https://evil.test.'});
  const result=await runHybridAgent({...req('What is the current BTC price?'),plan:vi.fn().mockResolvedValue(tool('quote')),explain,market:async plan=>({evidence:evidence(plan),artifact:calculateOrderArtifact(plan,evidence(plan)),text:'verified local prices'})});
  expect(explain).toHaveBeenCalledTimes(1);expect(result?.text).toBe('verified local prices');expect(result?.artifact).toBeNull();
 });
});

it('does not retry a failed plan through a continuation call and gives a safe cancellation fallback',async()=>{
 const r=req(initial);if(r.route.kind!=='market')throw Error('market');
 const history=[{role:'user',text:initial},{role:'coach',source:'rules',text:'previous plan',orderArtifact:calculateOrderArtifact(r.route.plan,evidence(r.route.plan))}];
 const explain=vi.fn(),market=vi.fn();
 const result=await runHybridAgent({...req('How can I cancel this order?',history),plan:vi.fn().mockRejectedValue(Error('rate limited')),explain,market});
 expect(result?.text).toMatch(/open orders.*cancel/i);expect(result?.text).not.toContain('Enter Price');expect(explain).not.toHaveBeenCalled();expect(market).not.toHaveBeenCalled();
});

it('explicit request to compute fresh prices never accepts an unrelated model general answer',async()=>{
 const market=vi.fn(async (plan:MarketPlan)=>({evidence:evidence(plan),artifact:calculateOrderArtifact(plan,evidence(plan)),text:'verified prices'}));
 const result=await runHybridAgent({...req(initial),plan:vi.fn().mockResolvedValue(tool('general')),explain:vi.fn().mockResolvedValue({reply:'This is a general finance question.'}),market});
 expect(market).toHaveBeenCalledTimes(1);expect(result?.text).toContain('verified prices');
});

it('retains a context artifact only within the relevant turn and allows short follow-up questions to reach semantic planning',async()=>{
 const r=req(initial);if(r.route.kind!=='market')throw Error('market');
 const artifact=calculateOrderArtifact(r.route.plan,evidence(r.route.plan))!;
 const history=[{role:'user',text:initial},{role:'coach',source:'rules',text:'previous plan',orderArtifact:artifact}];
 const q='What button do I press?';
 const options=req(q,history);
 expect(hybridEligible(options.route,artifact,q)).toBe(true);
 const market=vi.fn();
 const result=await runHybridAgent({...options,plan:vi.fn().mockResolvedValue(tool('order_instructions')),explain:vi.fn().mockResolvedValue({reply:'Review the order before pressing Buy.'}),market});
 expect(result?.text).toContain('Your previous order inputs');
 expect(market).not.toHaveBeenCalled();
 const unrelated=await runHybridAgent({...req('Explain the benefits of an emergency fund',history),plan:vi.fn().mockResolvedValue({reply:'An emergency fund provides a buffer against unexpected expenses.'}),explain:vi.fn(),market});
 expect(unrelated?.artifact).toBeNull();expect(unrelated?.text).not.toContain('Your previous order inputs');
});

it('private tool output is rendered locally and never sent back in continuation',async()=>{
 const r=req(initial);if(r.route.kind!=='market')throw Error('market');
 const artifact=calculateOrderArtifact(r.route.plan,evidence(r.route.plan))!;
 const history=[{role:'user',text:initial},{role:'coach',source:'rules',text:'previous plan',orderArtifact:artifact}];
 const explain=vi.fn(),market=vi.fn();
 const localVault=vi.fn().mockReturnValue('Private ledger total MYR 12345.67');
 const result=await runHybridAgent({...req('Can you check my recorded debt?',history),plan:vi.fn().mockResolvedValue({lookup:{name:'read_vault_fact',args:{metric:'recorded_debt',period:'all'}}}),explain,market,localVault});
 expect(result?.text).toBe('Private ledger total MYR 12345.67');expect(explain).not.toHaveBeenCalled();expect(market).not.toHaveBeenCalled();
});

it('resolves a semantic ordinal reference to the prior artifact without hardcoding all possible follow-ups',async()=>{
 const r=req(initial);if(r.route.kind!=='market')throw Error('market');
 const artifact=calculateOrderArtifact(r.route.plan,evidence(r.route.plan))!;
 const history=[{role:'user',text:initial},{role:'coach',source:'rules',text:'previous plan',orderArtifact:artifact}];
 const explain=vi.fn().mockResolvedValue({reply:'The middle level reflects a recent observed low.'});
 const result=await runHybridAgent({...req('Why did you pick the second one?',history),plan:vi.fn().mockResolvedValue(tool('order_explain')),explain,market:vi.fn()});
 expect(result?.artifact).toEqual(artifact);expect(explain.mock.calls[0][1]).toEqual({purpose:'order_explain',hasOrder:true,quotes:[],instrument:{symbol:'BTC',currency:'MYR'},method:'near_observed_low_deep'});
});

it('rejects model selection of entry for explicitly requested fresh quote and does not reveal unrelated private data',async()=>{
 const q='What is the current BTC price?';
 const market=vi.fn(async (plan:MarketPlan)=>({evidence:evidence(plan),artifact:calculateOrderArtifact(plan,evidence(plan)),text:'verified current quote'}));
 const result=await runHybridAgent({...req(q),plan:vi.fn().mockResolvedValue(tool('entry')),explain:vi.fn().mockResolvedValue({reply:'Here is the observed price.'}),market});
 expect(market.mock.calls[0][0].timing).toBe(false);expect(result?.artifact).toBeNull();
 const privateLookup=vi.fn().mockReturnValue('unrelated private balance');
 const second=await runHybridAgent({...req(q),plan:vi.fn().mockResolvedValue({lookup:{name:'read_vault_fact',args:{metric:'net_worth',period:'all'}}}),explain:vi.fn(),market,localVault:privateLookup});
 expect(privateLookup).not.toHaveBeenCalled();expect(second?.text).toContain('verified current quote');
});

it('suppresses a nonnumeric but wrong trading-pair instruction from the AI',async()=>{
 const r=req(initial);if(r.route.kind!=='market')throw Error('market');
 const artifact=calculateOrderArtifact(r.route.plan,evidence(r.route.plan))!;
 const history=[{role:'user',text:initial},{role:'coach',source:'rules',text:'previous plan',orderArtifact:artifact}];
 const result=await runHybridAgent({...req(follow,history),plan:vi.fn().mockResolvedValue(tool('order_instructions')),explain:vi.fn().mockResolvedValue({reply:'Select BTC/USDT, then enter Price and Total.'}),market:vi.fn()});
 expect(result?.modelUsed).toBe(false);expect(result?.text).not.toContain('BTC/USDT');expect(result?.text).toContain('0.00464052');
});

it('retains actual provider guidance after removing explicitly illustrative numerical parentheticals',async()=>{
 const r=req(initial);if(r.route.kind!=='market')throw Error('market');
 const artifact=calculateOrderArtifact(r.route.plan,evidence(r.route.plan))!;
 const history=[{role:'user',text:initial},{role:'coach',source:'rules',text:'previous plan',orderArtifact:artifact}];
 const explanation="To set a buy limit order on Hata, follow these steps for each order:\n\n1.  **Navigate to the Trading Pair:** Go to the Spot trading section for your desired asset (e.g., BTC/MYR).\n2.  **Select \"Buy\":** Ensure you are on the \"Buy\" side of the order form.\n3.  **Choose \"Limit\":** Make sure the order type is set to \"Limit\".\n4.  **Input the Fields:** You must fill in two of the following three fields. The third will be calculated automatically:\n    *   **Price:** The price per unit of the asset in the quote currency (e.g., the cost of 1 BTC in MYR). This is the maximum price you are willing to pay.\n    *   **Amount:** The quantity of the asset you wish to buy (e.g., 0.01 BTC).\n    *   **Total:** The total amount you wish to spend in the quote currency (e.g., 1000 MYR).\n\n    You can enter a value in **Price** and then either **Amount** or **Total**. The exchange will calculate the missing value for you.\n\n5.  **Review Your Order:** Before confirming, carefully review all the details of your order, including the price, amount, and total cost.\n6.  **Confirm:** Once you are sure everything is correct, click the button to place the order.\n\nRemember to review each order separately, especially if you are placing multiple orders.";
 const result=await runHybridAgent({...req(follow,history),plan:vi.fn().mockResolvedValue(tool('order_instructions')),explain:vi.fn().mockResolvedValue({reply:explanation}),market:vi.fn()});
 expect(result?.modelUsed).toBe(true);expect(result?.text).toContain('Navigate to the Trading Pair');expect(result?.text).not.toContain('0.01 BTC');expect(result?.text).not.toContain('1000 MYR');expect(result?.text).toContain('0.00464052');
});

it('does not render a wrong-language AI response for an English query',async()=>{
 const result=await runHybridAgent({...req('What is the current BTC price?'),plan:vi.fn().mockResolvedValue(tool('quote')),explain:vi.fn().mockResolvedValue({reply:"对于本月供款，若希望以较接近当前市价的水平买入，限额应设定在当前参考价稍低的位置；若希望获得更深折价，则限额会明显更低，但成交概率也会相应降低。由于近期已出现的低位不代表未来仍能提供支撑，需留意限价可能无法成交。请在下单前逐笔核对委托详情。"}),market:async p=>({evidence:evidence(p),artifact:calculateOrderArtifact(p,evidence(p)),text:'verified English market entry table'})});
 expect(result?.modelUsed).toBe(false);expect(result?.text).toBe('verified English market entry table');
});

it('serves a new exact limit-price calculation directly from the tool instead of paying a second model to re-interpret the budget',async()=>{
 const explain=vi.fn().mockResolvedValue({reply:'Model incorrectly conflates the contribution with a unit price.'});
 const market=vi.fn(async (p:MarketPlan)=>({evidence:evidence(p),artifact:calculateOrderArtifact(p,evidence(p)),text:'exact verified limit table'}));
 const plan=vi.fn().mockResolvedValue(tool('entry'));
 const result=await runHybridAgent({...req(initial),plan,explain,market});
 expect(plan).toHaveBeenCalledTimes(1);expect(market).toHaveBeenCalledTimes(1);expect(explain).not.toHaveBeenCalled();expect(result?.text).toBe('exact verified limit table');expect(result?.artifact?.rows[0].budget).toBe(950);
});

it('replays the verified live intent choices and actual English Hata response with three logical calls and exact order values',async()=>{
 const plan=vi.fn().mockResolvedValueOnce(tool('entry')).mockResolvedValueOnce(tool('order_instructions'));
 const explain=vi.fn().mockResolvedValue({reply:"To set a buy limit order on Hata, follow these steps for each order:\n\n1.  Navigate to the **Trade** section and select **Spot**.\n2.  Choose the asset you wish to buy (e.g., BTC) and the currency you are spending (e.g., MYR).\n3.  Select the **Buy** option and then choose **Limit** as the order type.\n4.  You will see fields for **Price** and either **Amount** or **Total**:\n    *   **Price**: Enter the price per unit of the asset in the quote currency (e.g., MYR per BTC).\n    *   **Amount**: Enter the quantity of the asset you wish to purchase.\n    *   **Total**: Enter the total amount in the quote currency you wish to spend.\n5.  Review the order details carefully before confirming.\n\nRemember to review each order separately before submission."});
 const market=vi.fn(async (p:MarketPlan)=>({evidence:evidence(p),artifact:calculateOrderArtifact(p,evidence(p)),text:'verified limit price table'}));
 const first=await runHybridAgent({...req(initial),plan,explain,market});
 const history=[{role:'user',text:initial},{role:'coach',source:'rules',text:first!.text,orderArtifact:first!.artifact}];
 const second=await runHybridAgent({...req(follow,history),plan,explain,market});
 expect(plan).toHaveBeenCalledTimes(2);expect(explain).toHaveBeenCalledTimes(1);expect(market).toHaveBeenCalledTimes(1);
 expect(first?.text).toBe('verified limit price table');expect(second?.modelUsed).toBe(true);
 expect(second?.text).toContain('Navigate to the **Trade** section');expect(second?.text).toContain('0.00464052');expect(second?.text).toContain('BTC/MYR');
});
