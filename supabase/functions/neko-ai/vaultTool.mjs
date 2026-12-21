export const vaultToolName='read_vault_fact'
export const activityToolName='search_vault_activity'
const spending=['highest_daily_spend','lowest_daily_spend','total_spend']
const metrics=[...spending,'portfolio_value','portfolio_allocation','recorded_debt','savings_goals','net_worth','budget_progress','emergency_reserve']
const originalMetrics=['highest_daily_spend','total_spend','portfolio_value','portfolio_allocation','recorded_debt','savings_goals']
const periods=['all','today','yesterday','this_month','last_month','unsupported']
export const vaultToolDescription='Read one fact from the current user’s NekoPocket vault. Use only for their own tracked data. For spending use all only when no period is stated, or unsupported for an unsupported date, range, category, merchant or comparison. For other metrics use all for the current snapshot or unsupported for a filtered or historical lookup. Do not call for advice.'
export const vaultToolSchema={type:'object',properties:{
 metric:{type:'string',enum:metrics},period:{type:'string',enum:periods}
},required:['metric','period'],additionalProperties:false}
export const activityToolDescription='Find up to five recent recorded transactions for the current user by a merchant or category name copied verbatim from their typed question. Never infer a name from other data and never search receipts, notes, account IDs, other accounts, or the web. If no name is specified, ask one clarification.'
export const activityToolSchema={type:'object',properties:{
 query:{type:'string'},period:{type:'string',enum:periods}
},required:['query','period'],additionalProperties:false}
const key=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()
export const legacyVaultToolSchema={...vaultToolSchema,properties:{...vaultToolSchema.properties,metric:{type:'string',enum:originalMetrics}}}
export function validVaultTool(call,question='',expanded=true){
 const a=call?.args
 if(!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).length!==2
    ||!Object.hasOwn(a,'period')||!periods.includes(a.period))return null
 if(call.name===activityToolName){
   if(!expanded)return null
   if(!Object.hasOwn(a,'query')||typeof a.query!=='string'||a.query.length>64||!/^[\p{L}\p{N}][\p{L}\p{N} .'’&-]*$/u.test(a.query))return null
   const term=key(a.query)
   return term.length>=2&&(' '+key(question)+' ').includes(' '+term+' ') ? {name:activityToolName,args:{query:a.query,period:a.period}}:null
 }
 if(call.name!==vaultToolName||!Object.hasOwn(a,'metric')||!(expanded?metrics:originalMetrics).includes(a.metric)
    ||(!spending.includes(a.metric)&&!['all','unsupported'].includes(a.period)))return null
 return {name:vaultToolName,args:{metric:a.metric,period:a.period}}
}
