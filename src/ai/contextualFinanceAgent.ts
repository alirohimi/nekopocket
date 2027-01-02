import {spendingReviewPeriod,renderSpendingReview} from './spendingReview';
// One client-owned contextual coordinator. The model plans intent; the
// unlocked vault is the only source of private facts and numeric answers.
import {validateTaskFrame,validateContextualPlan,type FinanceTaskFrame,type ContextualPlan,type FinanceTask,type FinanceScope,type FinancePeriod} from '../../supabase/functions/neko-ai/contextualAgent.mjs';
import type {CoachContext} from './coach';
import {boundedCoachHistory} from './privateThread';
import {answerVaultQuestion,answerVaultTool,localVaultIntent} from './localVaultAnswers';
import {portfolioOverview,portfolioRecommendations,portfolioResilience} from './portfolioResilience';
import {resolvePortfolioReviewFrame,type PortfolioReviewFrame} from './portfolioReviewContext';
import {capitalDeploymentRequest,type CapitalAllocationArtifact} from './localCapitalDeployment';
import {localSpendIntent,resolveSpendFollowup} from './localSpend';
import {answerFinanceInsight,financeInsightIntent} from './financeInsights';
import {buildPrivateFinanceSnapshot,renderCombinedAssets,renderInvestmentProfit,renderCombinedScenario} from '../insights/privateFinanceSnapshot';
import {formatMoney} from '../domain/enums';
type Goal=NonNullable<PortfolioReviewFrame['goal']>;
export type FinanceTaskState={frame:FinanceTaskFrame;goal?:Goal;years?:number};
type Turn={role:string;text:string;source?:string;financeTask?:unknown;capitalArtifact?:unknown};
type Local={kind:'local';text:string;state:FinanceTaskState;capitalArtifact?:CapitalAllocationArtifact};
export type ContextualResult=Local|{kind:'clarify';text:string}|{kind:'education';state:FinanceTaskState}|{kind:'market';purpose:'quote'|'history'|'entry'|'order_instructions'|'order_explain'|'order_quantity'|'order_compare';state:FinanceTaskState}|{kind:'out_of_scope';text:string};
const idLang=(q:string)=>/\b(?:aku|saya|tolong|dana|darurat|gimana|berapa|kemarin|bulan|tambahkan|semak|pelaburan|pensiun)\b/i.test(q);
const goals=['retirement','long-term','home','education'];
const financeFamily=(task:FinanceTask)=>task.startsWith('portfolio_')||task==='emergency_reserve'?'portfolio':task.startsWith('capital_')?'capital':task.startsWith('spend_')?'spend':task.startsWith('market_')||task.startsWith('order_')?'market':task;
const knownError=/^(?:Which part are you referring to\??|Tell me the topic|I couldn.t answer just now|I could not verify that answer|The AI provider|Verified market data is unavailable|Bagian yang mana|Aku belum bisa memverifikasi)/i;
export function validateFinanceTaskState(value:unknown):FinanceTaskState|null{
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['frame','goal','years'].includes(k)))return null;
 const v=value as FinanceTaskState,frame=validateTaskFrame(v.frame);
 if(!frame||v.goal!==undefined&&!goals.includes(v.goal)||v.years!==undefined&&(!Number.isInteger(v.years)||v.years<1||v.years>99))return null;
 return {frame,...(v.goal?{goal:v.goal}:{}),...(v.years?{years:v.years}:{})};
}
function frame(task:FinanceTask,scope:FinanceScope='none',period:FinancePeriod='current'):FinanceTaskState{
 return {frame:{v:1,task,scope,period}};
}
function inputPeriod(q:string):FinancePeriod{
 if(/\b(?:last month|bulan lalu|bulan lepas|bulan kemarin)\b/i.test(q))return 'last_month';
 if(/\b(?:this month|bulan ini)\b/i.test(q))return 'this_month';
 if(/\b(?:yesterday|kemarin|semalam)\b/i.test(q))return 'yesterday';
 if(/\b(?:today|hari ini)\b/i.test(q))return 'today';
 return 'all';
}
function taskForSpend(q:string):FinanceTask{
 return localSpendIntent(q)==='low'?'spend_lowest_day':localSpendIntent(q)==='peak'?'spend_highest_day':'spend_total';
}
/** Convert existing verified numeric-tool results into the common task
 * frame. Old parsers are offline/fast-path calculators, not competing state. */
export function taskForLocalAnswer(q:string,history:readonly Turn[],intent:string|null,prior?:FinanceTaskState|null):FinanceTaskState|null{
 const portfolio=resolvePortfolioReviewFrame(q,history);
 const scope:FinanceScope=prior?.frame.scope==='combined'&&financeFamily(prior.frame.task)==='portfolio'&&!resolvePortfolioReviewFrame(q,[])?'combined':'investments';
 if(intent==='portfolioOverview')return frame('portfolio_overview',/\b(?:overall|all|whole|entire|total|seluruh|semua|keseluruhan)\s+(?:recorded\s+)?(?:assets|aset)\b/i.test(q)?'combined':scope);
 if(intent==='resilience')return {...frame(portfolio?.response==='recommendations'?'portfolio_recommendations':'portfolio_resilience',scope),...(portfolio?.goal?{goal:portfolio.goal}:prior?.goal?{goal:prior.goal}:{}),...(portfolio?.years?{years:portfolio.years}:prior?.years?{years:prior.years}:{})};
 if(intent==='portfolio')return frame('portfolio_value','investments');
 if(intent==='allocation')return frame('portfolio_allocation','investments');
 if(intent==='emergency')return frame('emergency_reserve','reserve');
 if(intent==='netWorth')return frame('net_worth');
 if(intent==='budget'||intent==='debts'||intent==='goals')return frame(intent==='debts'?'debt':intent);
 if(intent==='activitySearch')return frame('spend_activity','none',inputPeriod(q));
 if(intent==='spendingReview')return frame('spend_review','none',spendingReviewPeriod(q)??'this_month');
 if(intent==='spending')return frame(taskForSpend(q),'none',inputPeriod(q));
 if(intent==='capitalDeployment'){
  const req=capitalDeploymentRequest(q,history);
  if(req?.review)return frame('portfolio_allocation','investments');
  return frame(req?.refinement?'capital_refine':'capital_distribution');
 }
 if(intent==='marketInsights')return frame('market_insights');
 const spending=resolveSpendFollowup(q,history);
 if(spending?.question)return frame(taskForSpend(spending.question),'none',inputPeriod(spending.question));
 const insight=financeInsightIntent(q);
 if(insight==='stress')return frame('portfolio_resilience','investments');
 if(insight==='cashflow')return frame('cashflow');
 if(insight==='fire')return frame('retirement');
 return null;
}
/** Only verified application metadata or previously successful local
 * user→tool pairs can be migrated. No numbers from earlier chat text. */
export function activeFinanceTask(history:readonly Turn[]):FinanceTaskState|null{
 const h=boundedCoachHistory(history);
 let last:FinanceTaskState|null=null;
 for(let i=0;i<h.length;i++){
  const t=h[i];
  if(t.role!=='coach')continue;
  if(t.financeTask!==undefined){last=validateFinanceTaskState(t.financeTask);continue;}
  const q=i>0&&h[i-1].role==='user'?h[i-1].text:null;
  if(t.source==='rules'&&q){
   const next=taskForLocalAnswer(q,h.slice(0,i-1),localVaultIntent(q,h.slice(0,i-1)),last);
   if(next){last=next;continue;}
  }
  // A known old scope-revision request that did not get a verified result
  // must not erase the preceding successful frame.
  if(q&&last&&(offlineFinancePlan(q,last)||t.source==='system'&&knownError.test(t.text)))continue;
  last=null;
 }
 return last;
}
const makePlan=(state:FinanceTaskState,p:Partial<ContextualPlan>,q:string):ContextualPlan=>({task:state.frame.task,scope:state.frame.scope,period:state.frame.period,transition:'revise',presentation:'brief',language:idLang(q)?'id':'en',...p});
function cleanPlan(p:ContextualPlan):ContextualPlan{const {task,scope,period,transition,presentation,language}=p;return {task,scope,period,transition,presentation,language};}
/** Narrow offline modifier grammar over a verified task. The online planner
 * can resolve paraphrases outside this grammar; fallback never guesses data. */
export function offlineFinancePlan(q:string,prior:FinanceTaskState|null):ContextualPlan|null{
 if(!prior)return null;
 const text=q.trim();
 if(prior.frame.task==='spend_review'&&/^(?:(?:what about|how about|and|for|kalau|kalo|untuk|dan)\s+)?(?:last month|this month|bulan ini|bulan lalu|bulan lepas)[?!.\s]*$/i.test(text))return cleanPlan(makePlan(prior,{period:inputPeriod(text),presentation:'recommendations'},q));
 if(financeFamily(prior.frame.task)!=='portfolio')return null;
 const reserve=/\b(?:emergency (?:fund|reserve|savings)|safety fund|dana darurat|tabung kecemasan|cash reserve)\b/i;
 const include=/\b(?:include|add|count|tambahkan|masukkan|sertakan|gabungkan|campur|termasuk)\b/i;
 const exclude=/\b(?:exclude|remove|without|jangan masukkan|kecuali|tanpa|pisah)\b/i;
 // Do not turn a new question about creating/withdrawing a reserve into a scope change.
 if(reserve.test(text)&&!(/\d|\b(?:how much|how to|create|start|withdraw|sell|buy|deposit|transfer|top[ -]?up|contribution|berapa|cara|buat|tarik|beli|jual|setor)\b/i.test(text))&&(include.test(text)!==exclude.test(text)))
  return cleanPlan(makePlan(prior,{task:/\b(?:stress|crash|downturn|drawdown|risk|simulasi|risiko|anjlok)\b/i.test(text)?'portfolio_resilience':prior.frame.task==='portfolio_value'?'portfolio_value':'portfolio_overview',scope:include.test(text)?'combined':'investments',period:'current'},q));
 return null;
}
/** The model does not need exact user-entered amounts to classify a request.
 * Leave original text untouched for the local tool. Do not send prior prose. */
export function plannerText(text:string):string{
 const num=String.raw`(?:\d[\d,.]*)(?:\s*[kKmM])?`;
 return text.replace(new RegExp(String.raw`\b(?:MYR|RM|USD|SGD|IDR|EUR|GBP|JPY|AUD|Rp)\s*${num}|(?:\$|€|£)\s*${num}|\b${num}\s*(?:MYR|RM|USD|SGD|IDR|EUR|GBP|JPY|AUD|ringgit|rupiah)\b`,'gi'),'[amount]').replace(/\b\d{8,}\b/g,'[number]');
}
export function validateEducationReply(raw:unknown):string|null{
 if(typeof raw!=='string'||!raw.trim()||raw.length>8000)return null;
 // Education has no vault data. A statement claiming to know private facts
 // is not a valid educational answer, even if formatted as finance prose.
 if(/\b(?:based on (?:the data in )?your (?:vault|records?|holdings|account|portfolio)|as per your (?:saved|recorded)|your (?:recorded|saved) (?:reserve|balance|portfolio|spending|investments?) (?:is|are|shows?)|your (?:emergency (?:reserve|fund)|balance|total spend|portfolio value)\s*(?:is|:)|according to your vault|data (?:vault|portofolio) (?:kamu|mu|anda))\b/i.test(raw))return null;
 if(/\b(?:you (?:have|own|spent|hold|invested|saved)|your (?:emergency (?:reserve|fund)|balance|total spend|portfolio value|holdings|investments))[^.!?\n]{0,70}(?:\b(?:MYR|USD|RM|IDR|SGD|none|zero|not recorded)\b|\$|\d)/i.test(raw))return null;
 return raw.trim();
}
const clarify=(id:boolean,prior?:FinanceTaskState|null):ContextualResult=>({kind:'clarify',text:prior&&financeFamily(prior.frame.task)==='portfolio'?(id?'Apakah mau melihat total aset termasuk dana darurat, komposisi investasi, atau risikonya?':'Do you want the combined assets including your reserve, the investment allocation, or risk analysis?'):(id?'Bagian keuangan mana yang ingin kamu periksa?':'Which financial measure would you like me to check?')});
export function runFinancePlan(raw:unknown,q:string,history:readonly Turn[],ctx:CoachContext,now:number):ContextualResult{
 let p=validateContextualPlan(raw);const prior=activeFinanceTask(history);
 if(!p)return clarify(idLang(q),prior);
 // Explicit state edits are authoritative user inputs. The semantic planner
 // cannot reinterpret a scope edit as a different calculator, or a goal/horizon
 // declaration as a request for a new retirement-number projection.
 const scopeEdit=offlineFinancePlan(q,prior);
 const goalEdit=prior&&financeFamily(prior.frame.task)==='portfolio'
   ?resolvePortfolioReviewFrame(q,[{role:'user',text:'Review my investment portfolio'}]):null;
 if(scopeEdit)p={...p,task:scopeEdit.task,scope:scopeEdit.scope,transition:'revise',period:scopeEdit.period};
 else if(goalEdit?.refinement==='goal'||goalEdit?.refinement==='horizon')
  p={...p,task:'portfolio_recommendations',scope:prior?.frame.scope==='combined'?'combined':'investments',period:'current',transition:'revise',presentation:'recommendations'};
 const review=spendingReviewPeriod(q);
 if(review)p={...p,task:'spend_review',scope:'none',period:review,transition:'new'};
 else if(p.task==='spend_total'&&p.presentation==='recommendations'&&['current','this_month','last_month'].includes(p.period))p={...p,task:'spend_review',period:p.period==='current'?'this_month':p.period};
 const id=p.language==='id';
 if(p.task==='out_of_scope')return {kind:'out_of_scope',text:id?'Aku hanya bisa membantu hal keuangan.':'I can help with finance questions.'};
 if(p.task==='clarify')return clarify(id,prior);
 if(p.transition!=='new'&&!prior)return clarify(id,null);
 if(p.transition!=='new'&&prior&&financeFamily(p.task)!==financeFamily(prior.frame.task)&&!(financeFamily(prior.frame.task)==='capital'&&financeFamily(p.task)==='market'))return clarify(id,prior);
 const scope=p.transition==='continue'&&prior&&financeFamily(prior.frame.task)==='portfolio'&&p.task.startsWith('portfolio_')&&prior.frame.scope==='combined'?'combined':p.scope;
 const state:FinanceTaskState={frame:{v:1,task:p.task,scope,period:p.period}};
 if(financeFamily(p.task)==='portfolio'){
  const goal=resolvePortfolioReviewFrame(q,[{role:'user',text:'Review my investment portfolio'}]);
  if(prior&&financeFamily(prior.frame.task)==='portfolio'){if(prior.goal)state.goal=prior.goal;if(prior.years)state.years=prior.years;}
  if(goal?.goal){if(state.goal!==goal.goal)delete state.years;state.goal=goal.goal;}
  if(goal?.years)state.years=goal.years;
 }
 const local=(text:string|null,artifact?:CapitalAllocationArtifact):ContextualResult=>text?{kind:'local',text,state,...(artifact?{capitalArtifact:artifact}:{})}:clarify(id,prior);
 const snapshot=()=>buildPrivateFinanceSnapshot(ctx,now);
 if(p.task==='portfolio_overview'||p.task==='portfolio_value'||p.task==='portfolio_allocation'){
  if(scope==='combined')return local(renderCombinedAssets(snapshot(),p.language));
  if(p.task==='portfolio_value'){const s=snapshot();return local(s.investments===null?(id?'Valuasi investasi belum lengkap.':'Investment valuation is incomplete.'):(id?'Investasi tercatat: ':'Recorded investments: ')+'**'+formatMoney(s.investments,s.base,{locale:id?'id-ID':'en-US'})+'**. '+(id?'Dana darurat terpisah.':'Emergency reserve is separate.'));}
  return local(portfolioOverview(ctx,id,now));
 }
 if(p.task==='portfolio_pnl')return local(renderInvestmentProfit(snapshot(),p.language));
 if(p.task==='portfolio_resilience'){
  const explicit=answerFinanceInsight(q,ctx,now);
  return local(explicit??(portfolioResilience(ctx,id,now)+(scope==='combined'?'\n\n'+renderCombinedScenario(snapshot(),p.language):'')));
 }
 if(p.task==='portfolio_recommendations'){
  return local(portfolioRecommendations(ctx,{purpose:'review',scope:'investments',response:'recommendations',language:p.language,goal:state.goal,years:state.years},now));
 }
 if(p.task==='emergency_reserve'){
  const s=snapshot();if(!s.reserve)return local(s.reserveStatus==='not-recorded'?(id?'Dana darurat belum tercatat.':'Emergency reserve is not recorded.'):(id?'Nilai dana darurat belum terverifikasi.':'Emergency reserve is not verified.'));
  const m=(n:number)=>formatMoney(n,s.base,{locale:id?'id-ID':'en-US'});
  return local(id?`**Dana darurat tercatat: ${m(s.reserve.reserve)}**. Dari jumlah itu, ${m(s.reserve.liquidValue)} ditandai likuid.`:`**Recorded emergency reserve: ${m(s.reserve.reserve)}**. Of that, ${m(s.reserve.liquidValue)} is marked liquid.`);
 }
 if(p.task==='capital_distribution'||p.task==='capital_refine'){
  const req=capitalDeploymentRequest(q,history);
  if(!req||req.amount===null||req.ambiguous)return {kind:'clarify',text:id?'Berapa dana baru yang ingin dialokasikan, atau rencana sebelumnya mana yang ingin diubah?':'What new contribution amount should I allocate, or which prior verified plan should I refine?'};
  let artifact:CapitalAllocationArtifact|undefined;return local(answerVaultQuestion(q,ctx,now,history,a=>artifact=a),artifact);
 }
 if(p.task==='spend_review')return local(renderSpendingReview(ctx,now,p.period,p.language));
 const metrics:Partial<Record<FinanceTask,string>>={spend_total:'total_spend',spend_lowest_day:'lowest_daily_spend',spend_highest_day:'highest_daily_spend',net_worth:'net_worth',budget:'budget_progress',debt:'recorded_debt',goals:'savings_goals'};
 const metric=metrics[p.task];if(metric)return local(answerVaultTool({name:'read_vault_fact',args:{metric,period:p.period==='current'?'all':p.period}},q,ctx,now));
 if(p.task==='spend_activity'||p.task==='market_insights')return local(answerVaultQuestion(q,ctx,now,history));
 if(p.task==='cashflow'||p.task==='retirement')return local(answerFinanceInsight(id?(p.task==='cashflow'?'Arus kas saya':'Target pensiun saya'):(p.task==='cashflow'?'My cash flow':'My retirement target'),ctx,now));
 const purposes={market_quote:'quote',market_history:'history',market_entry:'entry',order_instructions:'order_instructions',order_explain:'order_explain',order_quantity:'order_quantity',order_compare:'order_compare'} as const;
 if(Object.prototype.hasOwnProperty.call(purposes,p.task))return {kind:'market',purpose:purposes[p.task as keyof typeof purposes],state};
 if(p.task==='education'&&p.transition==='new'&&!/\b(?:my|mine|our|saya|aku|punyaku|milikku)\b/i.test(q))return {kind:'education',state};
 return clarify(id,prior);
}
