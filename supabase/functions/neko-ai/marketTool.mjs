export const marketToolName='read_public_market'
export const marketToolDescription='Fetch a public market quote or available recent history for an explicitly named ticker in the typed user message; no credentials, balances, units, private account information or trades. Copy the ticker exactly from the message; do not guess ambiguous names or exchanges. Select history for performance questions and timing for entry comparisons. The app executes the read-only public lookup and presents sourced evidence. Do not make up market values.'
export const marketCurrencies=['default','USD','MYR','IDR','SGD','EUR','GBP','JPY','AUD','CAD','CHF','HKD','CNY','THB','PHP','INR','VND','KRW']
export const marketToolSchema={type:'object',properties:{symbol:{type:'string'},currency:{type:'string',enum:marketCurrencies},detail:{type:'string',enum:['quote','history','timing']}},required:['symbol','currency','detail'],additionalProperties:false}
export function validMarketTool(call,question=''){
 const a=call?.args
 if(call?.name!==marketToolName||!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).length!==3||
    typeof a.symbol!=='string'||!/^[A-Z][A-Z0-9]{0,11}(?:\.(?:L|KL|SI|HK|TO|AX|DE|PA))?$/.test(a.symbol)||
    marketCurrencies.includes(a.symbol)||['RM','RP','ETF','DCA','AI','API','USA','CEO','ATH','USD','IDR','MYR'].includes(a.symbol)||
    !marketCurrencies.includes(a.currency)||!['quote','history','timing'].includes(a.detail)||
    !/\b(?:price|quote|market|value|stock|shares|invest|perform\w*|return|trade|trend|buy|sell|dip|peak|limit|today|now|harga|saham|beli|jual|performa|pasar|sekarang|hari ini)\b/i.test(question))return null
 const explicit=question.match(/(?<![A-Za-z0-9])[A-Z][A-Z0-9]{0,11}(?:\.(?:L|KL|SI|HK|TO|AX|DE|PA))?(?![A-Za-z0-9])/g)??[]
 if(!explicit.includes(a.symbol))return null
 return {name:marketToolName,args:{symbol:a.symbol,currency:a.currency,detail:a.detail}}
}
