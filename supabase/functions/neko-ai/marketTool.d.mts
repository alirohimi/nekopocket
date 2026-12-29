export const marketToolName: 'read_public_market';
export const marketCurrencies: string[];
export function validMarketTool(call:unknown,question:string): {name:'read_public_market';args:{symbol:string;currency:string;detail:'quote'|'history'|'timing'}}|null;
