export const vaultToolName='read_vault_fact'
const metrics=['highest_daily_spend','total_spend','portfolio_value','portfolio_allocation','recorded_debt','savings_goals']
const periods=['all','today','yesterday','this_month','last_month','unsupported']
export const vaultToolDescription='Read one fact from the current user’s NekoPocket vault. Use only when the user asks about their own tracked data. Match the metric exactly. For spending use all only when no period is stated, and unsupported for any unsupported date, range, category, merchant or comparison. For non-spending metrics use all for the current snapshot and unsupported for a historical or filtered lookup. Do not call for advice or other topics.'
export const vaultToolSchema={type:'object',properties:{
 metric:{type:'string',enum:metrics},period:{type:'string',enum:periods}
},required:['metric','period'],additionalProperties:false}
export function validVaultTool(call){
 if(!call||call.name!==vaultToolName)return null
 const a=call.args
 if(!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).length!==2
    ||!Object.hasOwn(a,'metric')||!Object.hasOwn(a,'period')
    ||!metrics.includes(a.metric)||!periods.includes(a.period)
    ||(!['highest_daily_spend','total_spend'].includes(a.metric)&&!['all','unsupported'].includes(a.period)))return null
 return {name:vaultToolName,args:{metric:a.metric,period:a.period}}
}
