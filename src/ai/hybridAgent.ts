// One bounded, read-only agent turn. The cloud never receives an OrderArtifact,
// vault, or history. It selects a purpose and narrates safe tool evidence.
import {validAgentTask,validAgentEvidence,type AgentPurpose,type AgentEvidence,type PublicQuote} from '../../supabase/functions/neko-ai/hybridAgent.mjs';
import {resolveMarketDecision,marketPlanFromLookup,type MarketEvidence} from './marketIntelligence';
import type {MarketPlan,MarketTurn} from './marketConversation';
import type {CoachRoute} from './coachMarketRouter';
import {findActiveOrderArtifact,renderOrderFields,type OrderArtifact} from './orderArtifact';
type Turn=MarketTurn&{source?:string;orderArtifact?:unknown};
type Response={reply?:string;lookup?:unknown};
type ExecutedMarket={text:string;artifact:OrderArtifact|null;evidence:readonly MarketEvidence[]};
type Result={text:string;artifact:OrderArtifact|null;modelUsed:boolean};
type Options={
 question:string;history:readonly Turn[];base:string;route:CoachRoute;
 plan?: (question:string)=>Promise<Response>;
 explain?: (question:string,evidence:AgentEvidence)=>Promise<Response>;
 market:(plan:MarketPlan)=>Promise<ExecutedMarket>;
 localVault?:(lookup:unknown)=>string|null;
 active?:()=>boolean;
};
const isId=(q:string)=>/\b(?:saya|aku|tolong|bagaimana|gimana|berapa|kenapa|masukkin|masukkan|beli)\b/i.test(q);
const orderTask=(p:AgentPurpose)=>p==='order_instructions'||p==='order_explain'||p==='order_quantity'||p==='order_compare';
// Only used as a safety invariant and offline fallback, not as the primary
// semantic planner. It separates an explicit UI procedure from recomputation.
export function fallbackOrderPurpose(q:string,hasOrder:boolean):AgentPurpose|null{
 const instruction=/\b(?:how (?:to|do i|can i|should i)|where (?:do i|can i)|steps?|walk me through|bagaimana|gimana|cara|langkah)\b/i.test(q);
 const action=/\b(?:input|enter|fill|click|tap|place|set|cancel|navigate|masukk?an|masukkin|isi|klik|pasang|batalkan)\b/i.test(q);
 const order=/\b(?:limit|order|trade|trading|exchange|hata|pesanan|bursa|pesan)\b/i.test(q);
 const explicitNewPrice=/\b(?:what price|which price|at what price|new (?:price|level)|different (?:price|level)|lower (?:price|level)|higher (?:price|level)|harga berapa|harga baru)\b/i.test(q);
 if(instruction&&action&&(order||hasOrder)&&!explicitNewPrice&&
   (/\b(?:input|fill|click|tap|cancel|navigate|masukkan|masukkin|isi|klik|batalkan)\b/i.test(q)||/\b(?:on|in|at|via|di)\s+(?:hata|the app|the exchange|app|bursa|platform)\b/i.test(q)||/\b(?:place|cancel)\s+(?:a |the |this |these |my )?(?:buy |limit |market )?orders?\b/i.test(q)))return 'order_instructions';
 if(hasOrder&&/\b(?:why|kenapa|mengapa|explain)\b/i.test(q)&&/\b(?:those|these|previous|three|levels|prices|tadi|harga|it)\b/i.test(q)&&!explicitNewPrice)return 'order_explain';
 if(hasOrder&&/\b(?:how many|how much|quantity|amount|berapa)\b/i.test(q)&&/\b(?:BTC|bitcoin|coins?|units?|quantity|jumlah|unit)\b/i.test(q)&&!explicitNewPrice)return 'order_quantity';
 if(/\b(?:compare|versus|vs\.?|difference|bandingkan|beda)\b/i.test(q)&&/\blimit\b/i.test(q)&&/\b(?:market|instant)\b/i.test(q))return 'order_compare';
 return null;
}
export function hybridEligible(route:CoachRoute,artifact:OrderArtifact|null,question=''):boolean{
 if(route.kind==='local')return false;
 return route.kind==='market'||route.kind==='clarify'||(route.kind==='cloud'&&(route.hasActiveMarket||!!artifact||!!fallbackOrderPurpose(question,!!artifact)));
}
function publicEvidence(results:readonly MarketEvidence[]):PublicQuote[]{
 return results.flatMap(r=>{
  const q=r.quote,h=r.history;
  if(!q)return [];
  return [{symbol:r.asset.symbol,currency:q.currency,price:q.price,asOf:q.asOf,source:q.source,status:q.status,
   ...(q.change24h===undefined?{}:{change:q.change24h}),...(h?.range7d?{low7d:h.range7d.low,high7d:h.range7d.high}:{}),
   ...(h?.change7d===undefined?{}:{change7d:h.change7d}),...(h?.change30d===undefined?{}:{change30d:h.change30d})}];
 }).filter(q=>!!validAgentEvidence({purpose:'quote',hasOrder:false,quotes:[q]})).slice(0,4);
}
// Numerical facts are rendered from tools, not language generation. Step
// numbering is permitted, but unsupported numeric claims and links are not.
function narrative(reply:Response|undefined,question:string):string|null{
 const raw=reply?.reply?.trim();
 if(!raw)return null;
 // Preserve useful reasoning but drop expressly illustrative parenthetical
 // examples; all remaining numerical claims must pass the original guard.
 const text=raw.replace(/\s*\((?:e\.g\.,?|for example,?|misalnya,?|contohnya,?)\s+[^()\r\n]{1,180}\)/gi,'').trim();
 const cjk=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
 if(!cjk.test(question)&&!/\b(?:chinese|mandarin|japanese|korean)\b/i.test(question)&&(text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu)??[]).length>=3)return null;
 if(!text||reply?.lookup!==undefined||text.length>3500)return null;
 const unnumbered=text.replace(/^\s*\d+[.)]\s+/gm,'');
 if(/\d|https?:\/\/|\[.*\]\(|<[^>]*>|\b(?:guaranteed profit|guaranteed fill|i have placed|order has been placed|i have bought|i executed|i placed your order)\b/i.test(unnumbered))return null;
 if(/I can only help with finance questions|Which part are you referring to|Saya hanya bisa membantu pertanyaan seputar keuangan/i.test(text))return null;
 return text;
}
const fallback=(p:AgentPurpose,id:boolean,hasOrder:boolean,hata:boolean):string=>{
 if(p==='order_instructions')return id? (hata?'Buka Hata → Trade → Spot → Buy → Limit. Isi Price dengan harga limit, lalu Total dengan dana atau Amount dengan jumlah aset. Ulangi setiap order dan periksa sebelum konfirmasi.':'Di bursa, pilih Spot → Buy → Limit. Masukkan Price dan Total atau Amount; periksa setiap order sebelum konfirmasi.'):(hata?'On Hata, open Trade → Spot → Buy → Limit. Enter Price, then either Total (quote currency) or Amount (asset quantity). Repeat for each order and review before confirming.':'Open Spot trading, select Buy → Limit, then enter the price and either the quote-currency total or asset quantity. Review each order before confirming.');
 if(p==='order_quantity')return hasOrder?(id?'Jumlah aset = dana ÷ harga limit. Berikut hasil per order sebelum biaya.':'Asset quantity equals budget divided by its limit price. Here are the amounts before fees.'):(id?'Aku belum punya rencana order sebelumnya untuk menghitung jumlah aset.':'I need a previous order plan or the budget and limit price to calculate the quantity.');
 if(p==='order_explain')return hasOrder?(id?'Level lebih dekat memberi peluang terisi lebih besar; level lebih jauh menyisakan dana jika harga turun. Rentang historis bukan jaminan support.':'The nearer level may fill sooner; the deeper levels conserve cash for a larger decline. Historical ranges are not guaranteed support.'):(id?'Aku belum punya level sebelumnya untuk dijelaskan.':'I do not have a previous entry plan to explain.');
 if(p==='order_compare')return id?'Limit mengontrol harga maksimum tetapi bisa tidak terisi; market biasanya langsung tereksekusi dengan risiko spread dan slippage. Periksa biaya bursa.':'A limit order controls your maximum purchase price but may not fill. A market order generally fills promptly but can incur spread and slippage. Check the exchange fees.';
 return id?'Aku belum bisa memverifikasi jawaban itu sekarang.':'I could not verify that answer right now.';
};
export async function runHybridAgent(o:Options):Promise<Result|null>{
 if(o.route.kind==='local')return null;
 const active=()=>o.active?.()!==false;
 const prior=findActiveOrderArtifact(o.history);
 const id=isId(o.question),fallbackPurpose=fallbackOrderPurpose(o.question,!!prior);
 let answer:Response|undefined;let planFailed=false;
 try{if(o.plan)answer=await o.plan(o.question);}catch{planFailed=true;}
 const explain=planFailed?undefined:o.explain;
 if(!active())return null;
 const selected=validAgentTask(answer?.lookup)?.args.purpose;
 // An explicit actionable procedure cannot silently refresh a prior plan.
 let purpose=fallbackPurpose??selected;
 const explicit=resolveMarketDecision(o.question,[],o.base);
 const different=prior&&explicit.kind==='market'&&explicit.plan.assets.length>0&&!explicit.plan.assets.some(a=>a.symbol===prior.symbol);
 const referencesOrder=!!(selected&&orderTask(selected))||o.route.kind==='market'||(o.route.kind==='cloud'&&o.route.hasActiveMarket)||!!fallbackPurpose||/\b(?:it|these|those|them|this|that|previous|next|button|field|price|order|amount|quantity|limit|step|tadi|itu|tersebut|harga|langkah)\b/i.test(o.question);
 const artifact=different||!referencesOrder?null:prior;
 const cancellation=purpose==='order_instructions'&&/\b(?:cancel|batalkan)\b/i.test(o.question);
 if(!fallbackPurpose&&explicit.kind==='market'&&(purpose==='general'||purpose==='quote'||purpose==='history'||purpose==='entry'||!!explicit.plan.orderBudget))purpose=explicit.plan.timing?'entry':explicit.plan.history?'history':'quote';
 if(!fallbackPurpose&&explicit.kind!=='market'&&answer?.lookup&&o.localVault){
   const local=o.localVault(answer.lookup);
   if(local)return {text:local,artifact:null,modelUsed:false};
 }
 if(!purpose&&answer?.lookup){
   const marketPlan=marketPlanFromLookup(answer.lookup,o.question,o.base);
   if(marketPlan)purpose=marketPlan.timing?'entry':marketPlan.history?'history':'quote';
 }
 if(!purpose&&o.route.kind==='market')purpose=o.route.plan.timing?'entry':o.route.plan.history?'history':'quote';
 if(!purpose&&o.route.kind==='clarify')return {text:o.route.message,artifact:null,modelUsed:false};
 if(!purpose){
   const text=narrative(answer,o.question);
   return {text:text??(o.route.kind==='cloud'&&o.route.clarification?o.route.clarification:fallback('general',id,false,false)),artifact:!text&&referencesOrder?artifact:null,modelUsed:!!text};
 }
 if(orderTask(purpose)||purpose==='general'){
   const context:AgentEvidence={purpose,hasOrder:!!artifact,quotes:[],...(artifact&&orderTask(purpose)?{instrument:{symbol:artifact.symbol,currency:artifact.currency}}:{}),...(purpose==='order_explain'&&artifact?{method:artifact.observedLow?'near_observed_low_deep' as const:'near_dip_deep' as const}:{})};
   let generated:string|null=null;
   try{if(explain)generated=narrative(await explain(o.question,context),o.question);}catch{/* preserve local fallback */}
   if(!active())return null;
   const hata=/\bhata\b/i.test(o.question);
   const showOrder=!!artifact&&!cancellation&&['order_instructions','order_quantity','order_explain'].includes(purpose);
   if(cancellation&&generated&&!/\b(?:cancel|batalkan)\b/i.test(generated))generated=null;
   if(generated&&artifact&&orderTask(purpose)){
     const pairs=generated.match(/\b[A-Z0-9]{2,12}\/[A-Z0-9]{2,12}\b/g)??[];
     if(pairs.some(pair=>pair!==artifact.symbol+'/'+artifact.currency))generated=null;
   }
   if(generated&&purpose==='order_instructions'&&!cancellation&&/\b(?:input|enter|fill|hata|masukkan|isi)\b/i.test(o.question)&&
     (!/\b(?:price|harga)\b/i.test(generated)||!/\b(?:amount|total|quantity|jumlah|amaun|nominal)\b/i.test(generated)))generated=null;
   const guidance=generated??(cancellation?(id?'Buka Open Orders dan pilih Cancel untuk pesanan yang masih terbuka. Tidak ada pesanan yang dibuat atau dibatalkan oleh Neko.':'Open Open Orders, locate the still-open order and choose Cancel. No order was placed or canceled by Neko.'):fallback(purpose,id,!!artifact,hata));
   const missing=!artifact&&['order_instructions','order_quantity','order_explain'].includes(purpose)?
      (id?'Jika ingin angka persis, buat rencana limit dulu.':'If you want exact inputs, generate an entry plan first.'):'';
   const link=hata&&purpose==='order_instructions'?'[Hata official limit order guide](https://support.hata.io/ms/articles/746311-apa-itu-pesanan-had-dan-bagaimana-cara-membuatnya)':'';
   return {text:[guidance,showOrder?renderOrderFields(artifact!,id):missing,link].filter(Boolean).join('\n\n'),artifact:orderTask(purpose)?artifact:null,modelUsed:!!generated};
 }
 const resolved=o.route.kind==='market'?o.route:resolveMarketDecision(o.question,o.history,o.base,purpose);
 const toolPlan=answer?.lookup?marketPlanFromLookup(answer.lookup,o.question,o.base):null;
 if(resolved.kind!=='market'&&!toolPlan)return {text:resolved.kind==='clarify'?resolved.message:(id?'Aset mana yang ingin kamu cek?':'Which asset would you like to look up?'),artifact:null,modelUsed:false};
 const basePlan=resolved.kind==='market'?resolved.plan:toolPlan!;
 // Semantic focus determines the requested operation; the local parser is
 // still the authority for explicit ticker, currency and typed order budget.
 const plan={...basePlan,timing:purpose==='entry',history:purpose!=='quote',...(purpose==='entry'&&resolved.kind==='market'&&resolved.state.orderBudget?{orderBudget:resolved.state.orderBudget}:{})};
 const result=await o.market(plan);
 if(!active())return null;
 // A fresh entry-level request is a numeric tool result, not a request for
 // the model to reinterpret a personal spending cap. Live UAT demonstrated
 // this extra generation could conflate a contribution with a unit price.
 // The semantic planner remains model-driven; 'why' and order instruction
 // tasks use narration. This also removes an unnecessary provider call.
 if(purpose==='entry')return {text:result.text,artifact:result.artifact,modelUsed:false};
 const context:AgentEvidence={purpose,hasOrder:!!result.artifact,quotes:publicEvidence(result.evidence)};
 let generated:string|null=null;
 try{if(explain&&context.quotes.length)generated=narrative(await explain(o.question,context),o.question);}catch{/* verified tool data remains available */}
 if(!active())return null;
 return {text:[generated,result.text].filter(Boolean).join('\n\n'),artifact:result.artifact,modelUsed:!!generated};
}
