import { resolveMarketDecision } from './marketIntelligence';
import type {MarketTurn,MarketDecision} from './marketConversation';
export type CoachRoute=Exclude<MarketDecision,{kind:'none'}>|{kind:'local';answer:string}|{kind:'cloud';hasActiveMarket:boolean;clarification?:string};
/** One decision for the private coach. Market resolution precedes generic
 * text and provider availability; a missing instrument is actionable. */
export function routeCoachMarket(question:string,history:readonly MarketTurn[],base:string,localAnswer:string|null):CoachRoute {
 const market=resolveMarketDecision(question,history,base);
 if(market.kind==='market'||market.kind==='clarify')return market;
 if(localAnswer!==null)return {kind:'local',answer:localAnswer};
 const names=market.state?.assets.map(a=>a.symbol).join(', ');
 return {kind:'cloud',hasActiveMarket:!!names,...(names?{clarification:'For '+names+', do you want the current price, recent price action, or illustrative entry levels?'}:{})};
}

/** A semantic provider is not the source of truth for local reference state.
 * A plain reply on the v4 reference path did not produce an accepted plan;
 * use a relevant local clarification instead of generic finance boilerplate.
 * An explicitly included cloud conversation is a different, consented path. */
export function contextualCloudReply(route:CoachRoute,reply:string,hasAuthorizedHistory=false):string {
 return route.kind==='cloud'&&route.hasActiveMarket&&!hasAuthorizedHistory
   ?route.clarification??'Which market detail would you like to check?'
   :reply;
}
