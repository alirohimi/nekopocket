export type MarketIntentDescriptor={reference:'active';operation:'quote'|'history'|'entry'};
export const marketIntentToolName:'resolve_market_reference';
export const marketIntentToolDescription:string;
export const marketIntentToolSchema:object;
export function validMarketIntentTool(call:unknown):{name:'resolve_market_reference';args:MarketIntentDescriptor}|null;
