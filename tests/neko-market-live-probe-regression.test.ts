import {describe,it,expect} from 'vitest';
import {routeCoachMarket, contextualCloudReply} from '../src/ai/coachMarketRouter';
const h=[{role:'user',text:'Consider BTC in MYR. Should I buy now or use a limit order?'},{role:'coach',text:'Recent market quote and illustrative entry options.'}];
describe('actual provider probe regression: local context binds a deictic action',()=>{
 it.each(['Where would you put it?','Where should I set it?','At which level would you place it?','Should I wait with this one?','Gimana kalau aku pasang itu?'])('routes %s without asking the provider',(q)=>{
  expect(routeCoachMarket(q,h,'MYR',null)).toMatchObject({kind:'market',plan:{assets:[{symbol:'BTC',currency:'MYR'}],timing:true}});
 });
 it('does not apply an ungrounded generic provider answer to an active ambiguous market turn',()=>{
  const route=routeCoachMarket('Could you explain that a little more?',h,'MYR',null);
  expect(route).toMatchObject({kind:'cloud',hasActiveMarket:true});
  expect(contextualCloudReply(route,'I can only help with finance questions.')).toMatch(/BTC.*current price.*entry levels/i);
  expect(contextualCloudReply({kind:'cloud',hasActiveMarket:false},'I can explain budgeting.')).toBe('I can explain budgeting.');
 });
 it('does not treat an explicit topic change as continuation',()=>{
  expect(routeCoachMarket('Where would you put it in my rent budget?',h,'MYR',null).kind).not.toBe('market');
  expect(routeCoachMarket('Where did I put it?',h,'MYR',null).kind).not.toBe('market');
 });
});
