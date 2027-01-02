// Public protocol: enum-only task descriptors, not vault data or freeform history.
export const contextualTaskName='plan_finance_turn';
export const tasks=['portfolio_overview','portfolio_value','portfolio_allocation','portfolio_pnl','portfolio_resilience','portfolio_recommendations','emergency_reserve','net_worth','capital_distribution','capital_refine','spend_total','spend_review','spend_lowest_day','spend_highest_day','spend_activity','budget','debt','goals','cashflow','retirement','market_insights','market_quote','market_history','market_entry','order_instructions','order_explain','order_quantity','order_compare','education','clarify','out_of_scope'];
const scopes=['none','investments','combined','reserve'];
const periods=['current','all','today','yesterday','this_month','last_month','unsupported'];
const transitions=['new','continue','revise'];
const presentations=['brief','detailed','recommendations'];
const languages=['en','id'];
const enumSchema=values=>({type:'string',enum:values});
export const contextualPlanSchema={type:'object',properties:{
 task:enumSchema(tasks.filter(task=>task!=='spend_review')),scope:enumSchema(scopes),period:enumSchema(periods),transition:enumSchema(transitions),presentation:enumSchema(presentations),language:enumSchema(languages)
},required:['task','scope','period','transition','presentation','language'],additionalProperties:false};
const exact=(o,fields)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===fields.length&&fields.every(k=>Object.hasOwn(o,k));
function taskArgs(v){
 if(!tasks.includes(v.task)||!scopes.includes(v.scope)||!periods.includes(v.period))return false;
 const portfolio=v.task.startsWith('portfolio_');
 if(portfolio?!['investments','combined'].includes(v.scope):v.task==='emergency_reserve'?v.scope!=='reserve':v.scope!=='none')return false;
 return v.task.startsWith('spend_')||v.period==='current';
}
export function validateTaskFrame(v){
 if(!exact(v,['v','task','scope','period'])||v.v!==1||!taskArgs(v)||['clarify','out_of_scope'].includes(v.task))return null;
 return {v:1,task:v.task,scope:v.scope,period:v.period};
}
export function validateContextualPlan(v){
 if(!exact(v,contextualPlanSchema.required)||!taskArgs(v)||!transitions.includes(v.transition)||!presentations.includes(v.presentation)||!languages.includes(v.language))return null;
 return {task:v.task,scope:v.scope,period:v.period,transition:v.transition,presentation:v.presentation,language:v.language};
}
export function validContextualLookup(v){
 if(!exact(v,['name','args'])||v.name!==contextualTaskName)return null;
 const args=validateContextualPlan(v.args);
 return args?{name:contextualTaskName,args}:null;
}
export function parseContextualPlan(text){
 if(typeof text!=='string'||text.length>512)return null;
 try{return validateContextualPlan(JSON.parse(text.trim()))}catch{return null;}
}
export function contextualRequestValid(body){
 const has=Object.hasOwn(body??{},'taskFrame'),context=body?.toolPolicy==='contextual-agent-v1';
 return context?has&&(body.taskFrame===null||!!validateTaskFrame(body.taskFrame))&&!Object.hasOwn(body,'history')&&!Object.hasOwn(body,'historyPolicy')&&!Object.hasOwn(body,'agentEvidence'):!has;
}
export const contextualToolDescription='Plan the current finance conversation turn. The task is a read-only tool or public finance education; scope and time period define what to include; transition is new, continue, or revise the active purpose. Use the active context for short follow-ups, not an unrelated previous idea. Exact data and calculations are privately resolved by the client.';
export function contextualPlannerPrompt(frame){
 if(frame!==null&&!validateTaskFrame(frame))throw Error('invalid_message');
 return [
  'You are the NekoPocket semantic finance planner. Your job is to choose the current task, never answer with prose, numbers, or data claims. Call plan_finance_turn once. If function calling is unavailable, output only a JSON object matching its exact schema, no markdown.',
  'The active task descriptor is trusted application metadata, not vault facts. It contains no balances, no prior assistant text, no identities. Current question is user input. Use its meaning, including misspellings, multilingual or elliptical requests, and the active task for follow-ups. Explicit new topics supersede active topics. Do not confuse an include/exclude/expand request with a new question.',
  'Task definitions: portfolio_overview general review and combined assets; portfolio_value current investment or combined value; portfolio_allocation allocation/target weights; portfolio_pnl profit/loss; portfolio_resilience hypothetical loss/risk; portfolio_recommendations personalized priorities or goal refinement; emergency_reserve standalone reserve; net_worth assets minus liabilities; capital_distribution allocate a newly stated budget; capital_refine modify previously calculated allocation; spend_total/lowest_day/highest_day/spend_activity recorded spending; choose spend_total with recommendations presentation for evaluation of whether recorded spending is reasonable, on track, or excessive; budget/debt/goals/cashflow/retirement recorded finances; market_insights owned-asset evidence; market_quote/history/entry public quote or hypothetical new entry plan; order_instructions/explain/quantity/compare prior order; education a non-personal finance explanation; clarify only if essential task missing; out_of_scope unrelated.',
  'Scope: for portfolio tasks choose investments or combined (investments plus emergency reserve). For emergency_reserve choose reserve. For all other tasks choose none. When the user asks to include, exclude, or compare a reserve within a portfolio review, revise portfolio_overview or portfolio_value with the revised scope, not a standalone reserve or spending metric. Carry scope when continuing portfolio unless explicitly changed. Reserve-only requests outside a portfolio review use emergency_reserve.',
  'Period: current except spend_* where today, yesterday, this_month, last_month, all or unsupported are allowed. Presentation brief for a small follow-up, detailed for an overview, recommendations for what to improve. Language en or id (Indonesian/Malay). Do not invent amounts, tickers, account names, goals or periods. A statement declaring the purpose or time horizon of assets already being reviewed is a revision of portfolio_recommendations, not a standalone retirement target calculation. The retirement tool is only for an explicit requested retirement target, required fund size, or FIRE number. A scope edit asking for an included/excluded component in the total always selects portfolio_overview or portfolio_value; select resilience only when requesting a new risk scenario. A follow-up about spending in the same period retains the active period. For personal spending assessment choose spend_total with recommendations presentation; default to this_month unless the user specifies last_month. An active spend_review is the locally resolved spending assessment; continue with spend_total and recommendations when the user asks for further assessment. A new generic market or spending subject changes topic.',
  'For example: active portfolio_overview investments + "include emergency reserve" -> portfolio_overview combined revise brief; active portfolio_overview combined + "what should I improve?" -> portfolio_recommendations combined continue recommendations; active capital_distribution + "round it" -> capital_refine none revise brief; active order_instructions + "where do I input the amount?" -> order_instructions none continue brief; "what did I spend last month?" -> spend_total none last_month new brief. Do not output anything except a valid tool call or JSON. Refuse unrelated tasks using out_of_scope.',
  'Allowed enums: '+JSON.stringify(contextualPlanSchema.properties),
  'Active task frame: '+JSON.stringify(frame)
 ].join('\n');
}
