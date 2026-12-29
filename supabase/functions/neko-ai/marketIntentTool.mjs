// Semantic planner returns an intent, never a market query, balance or action.
// The client validates and binds the reference to its own encrypted context.
export const marketIntentToolName='resolve_market_reference'
export const marketIntentToolDescription='Classify a contextual finance market request that refers to an earlier instrument without naming a ticker in the current message. Examples include entry levels, price action, market price, or an omitted asset such as "what about its chart?". Choose quote, history, or entry. Return only reference=active; do not ask for balances, private records, trades, symbols or URLs. If the topic is clearly unrelated to finance, do not call this tool. The app will verify the active subject or ask a clarification.'
export const marketIntentToolSchema={type:'object',properties:{reference:{type:'string',enum:['active']},operation:{type:'string',enum:['quote','history','entry']}},required:['reference','operation'],additionalProperties:false}
export function validMarketIntentTool(call){
 const a=call?.args
 if(call?.name!==marketIntentToolName||!a||typeof a!=='object'||Array.isArray(a)||
  Object.keys(a).length!==2||a.reference!=='active'||!['quote','history','entry'].includes(a.operation))return null
 return {name:marketIntentToolName,args:{reference:'active',operation:a.operation}}
}
