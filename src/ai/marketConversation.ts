import {boundedCoachHistory} from './privateThread';
// Context is an application-owned state machine, reconstructed from encrypted
// thread turns. Model text, quote values and private vault rows are not state.
export type MarketAsset =
 | {kind:'crypto';symbol:string;id:string;currency:string}
 | {kind:'listed';symbol:string}
 | {kind:'fx';symbol:string;from:string;to:string};
export type MarketOperation='quote'|'history'|'entry';
type OrderBudget={symbol:string;currency:string;amount:number};
export type MarketPlan={assets:MarketAsset[];timing:boolean;history:boolean;id:boolean;limited:boolean;entrySymbol?:string;orderBudget?:OrderBudget};
export type MarketTurn={role:string;text:string;marketSubject?:MarketSubject;marketIntent?:MarketReference};
export type MarketReference={reference:'active';operation:MarketOperation};
export type MarketSubject={symbol:string;detail:'quote'|'history'|'timing';currency:string};
export type MarketState={assets:MarketAsset[];operation:MarketOperation;pending:boolean;anchorQuestion?:string;focus?:string;orderBudget?:OrderBudget};
export type MarketDecision={kind:'market';plan:MarketPlan;state:MarketState}
 | {kind:'clarify';message:string;state:MarketState}
 | {kind:'none';state:MarketState|null};
type ResolveAssets=(text:string,base:string)=>MarketAsset[];
type ResolveSubject=(subject:unknown,typedQuestion:string,base:string)=>MarketAsset|null;
type Language=(text:string)=>boolean;
type Intent={operation:MarketOperation|null;currency?:string;reference:boolean;blocked:boolean};
const currencies='MYR|USD|IDR|SGD|EUR|GBP|JPY|AUD|CAD|CHF|HKD|CNY|THB|PHP|INR|VND|KRW';
const currencyPattern=new RegExp('\\b(?:in|to|dalam|ke|denominated in)\\s+('+currencies+')\\b','i');
const currencyOnly=new RegExp('^(?:in |dalam |ke )?('+currencies+')(?: please| saja| aja)?[?!.]*$','i');
// Compositional lexical features are used on-device for high-confidence
// routes; arbitrary language may use the constrained semantic tool instead.
// Do not infer a market intent from an isolated "today", "buy", or "price".
const retailOrPrivate=/\b(?:laptop|phone|shoes|camera|car rental|flight|hotel|groceries|food|rent|rental|salary|wage|internet bill|electricity bill|water bill|wifi|cooking|cook|weather|shopping|laundry|makanan|gaji|sewa|belanja|tagihan|cuaca|masak|sepatu|telepon|handphone|bil elektrik|bil air)\b/i;
const privateRecord=/\b(?:purchase price|cost basis|average (?:cost|purchase price|buy price)|actual (?:cost|purchase)|how much (?:did i|have i) (?:spend|pay|buy|sell)|my (?:balance|holdings|transactions)|customer support|journal entry)\b/i;
const newObject=/\b(?:history|price|cost|chart|performance|market value)\s+of\s+(?!(?:it(?:\b|$)|(?:this|that|the)\s+(?:asset|coin|stock|market)(?:\b|$)|(?:this|that)\s*[?!.]*$))/i;
const outsideDomain=/\b(?:poem|poetry|recipe|coding|programming|software bug|song|lyrics|translate|movie|restaurant|airline ticket|country|politician|sports score|football score|story|puisi|resep|kode|film|restoran)\b/i;
const privateOnly=/\b(?:journal entry|spend|spending|expense|expenses|transaction|transactions|pengeluaran|transaksi|saldo bank|bank balance|emergency fund|dana darurat)\b/i;
const order=/\b(?:buy\s+limit|limit\s+(?:order|price|buy)|price\s+limit|buy\s+order|market\s+order|entry\s+(?:price|level|zone|point)|buy\s+(?:zone|zones|level|levels)|entry\s+(?:level|levels|zones)|set\s+(?:a\s+|my\s+|the\s+)?limit|pasang\s+(?:limit|order)|level\s+masuk|harga\s+masuk|titik\s+masuk|nak\s+letak|limit\s+prices?)\b/i;
const dip=/\b(?:pullback|dip|dca|accumulat(?:e|ion)|buy\s+now|buy\s+today|buy\s+immediately|buy\s+it\s+right\s+away|buy\s+right\s+away|market\s+timing|beli\s+sekarang|kapan\s+(?:cocok\s+)?masuk|masuk\s+sekarang|turun\s+lagi)\b/i;
const technical=/\b(?:price\s+action|support|resistance|candles?|candlesticks?|ohlc|chart|grafik|technical\s+analysis|volatility|drawdown|all.time\s+high|ath|trend|range|highs?\s+(?:and|or)\s+lows?|recent\s+(?:high|low)|peak|puncak|performa|riwayat|histor(?:y|ical)|performance|returns?|compar(?:e|ison)|bandingkan)\b/i;
const movement=/\b(?:moved|movement|changed|change|up or down|performance|perubahan|pergerakan|naik|turun)\b/i;
const period=/\b(?:\d+\s*(?:d|days?|weeks?|months?|hari|minggu|bulan)|this week|last week|past week|this month|last month|past month|minggu ini|bulan ini)\b/i;
const price=/\b(?:price|prices|quote|market value|spot|harga|nilai tukar|exchange rate|kurs)\b/i;
const explicitMarket=/\b(?:market|trading|stock|shares|saham|pasar|crypto|kripto|forex|exchange)\b/i;
const buyVerb=/\b(?:buy|buying|purchase|enter|entry|beli|masuk)\b/i;
const timingQualifier=/\b(?:set|place|put|wait|lower|below|under|near|reasonable|sensible|make sense|best|exact|berapa|pasang|cocok|kapan)\b/i;
const reference=/\b(?:it|its|that|this|previous|those|there|tadi|itu|tersebut|nya)\b/i;
const simpleFollowup=/^\s*(?:and|so|what about|how about|what is|what's|whats|how much|berapa|gimana|bagaimana|kalau|kalo|show me|give me|tell me|any|what|which|at what)?\s*(?:the |its |it |that |this )?(?:last |next )?(?:price|quote|market price|today|now|\d+\s*(?:d|days?|weeks?|months?)|past month|past week|performance|trend|drawdown|how much|harga|kapan|sekarang|puncak)\s*[?!.]*$/i;

export function classifyMarketIntent(text:string,hasAsset:boolean,state:MarketState|null):Intent {
 const q=text.trim(); const explicitCurrency=currencyPattern.exec(q)?.[1]?.toUpperCase()??currencyOnly.exec(q)?.[1]?.toUpperCase();
 if(!q)return {operation:null,reference:false,blocked:false};
 const b=retailOrPrivate.test(q)||privateOnly.test(q);
 if(privateRecord.test(q)||outsideDomain.test(q)||(!hasAsset&&newObject.test(q)))return {operation:null,reference:false,blocked:true};
 const e=order.test(q)||dip.test(q)||(price.test(q)&&(timingQualifier.test(q)||buyVerb.test(q)))||(buyVerb.test(q)&&timingQualifier.test(q))||((hasAsset||!!state)&&/\blimit\b/i.test(q)&&timingQualifier.test(q));
 const h=technical.test(q)||period.test(q)||(movement.test(q)&&(hasAsset||!!state));
 const p=price.test(q)||(hasAsset&&explicitMarket.test(q)&&/\b(?:live|current|today|latest|now|sekarang|hari ini)\b/i.test(q));
 const relative=!!state&&(simpleFollowup.test(q)||!!explicitCurrency||reference.test(q));
 // A compound portfolio request can also have an explicit market subtask,
 // but an unrelated new object cannot inherit yesterday's ticker.
 if(b&&!(hasAsset&&(order.test(q)||dip.test(q)||p)))return {operation:null,reference:false,blocked:true};
 const strong=order.test(q)||dip.test(q)||technical.test(q)||(price.test(q)&&timingQualifier.test(q));
 const buyWithMarket=buyVerb.test(q)&&(hasAsset||!!state)&&(timingQualifier.test(q)||/\b(?:limit|peak|puncak|now|today|sekarang|right away|immediately)\b/i.test(q));
 let operation:MarketOperation|null=null;
 // A referring action ("where would you put it?") has a well-defined
 // meaning when the active objective is already entry timing. Bind it
 // locally rather than ask a stateless LLM to reconstruct a hidden topic.
 const inheritedEntry=state?.operation==='entry'&&reference.test(q)&&timingQualifier.test(q)&&
  !/\b(?:did i|did you|have i|had i|was it|where did|tadi sudah)\b/i.test(q);
 if(e&&(hasAsset||!!state||strong)||buyWithMarket||inheritedEntry)operation='entry';
 else if(h&&(hasAsset||!!state||/\b(?:price action|support and resistance|candlestick|ohlc|drawdown)\b/i.test(q)))operation=state?.operation==='entry'&&/\bprice action\b/i.test(q)?'entry':'history';
 else if(p&&(hasAsset||!!state||explicitMarket.test(q)))operation=state?.operation==='entry'&&!hasAsset?'entry':'quote';
 else if(relative&&(simpleFollowup.test(q)||!!explicitCurrency))operation=state!.operation;
 // A short currency modifier should preserve the previous objective.
 if(explicitCurrency&&relative&&!e&&!h&&!hasAsset)operation=state!.operation;
 return {operation,currency:explicitCurrency,reference:relative||strong,blocked:false};
}

function withCurrency(assets:MarketAsset[],currency?:string):MarketAsset[]{
 return assets.map(a=>a.kind==='crypto'&&currency?{...a,currency}:a);
}
const subjectLabel=(a:MarketAsset)=>a.kind==='crypto'?a.symbol+'/'+a.currency:a.symbol;
// Only a positive, unambiguous amount attached to a named purchase is an
// order budget. A portfolio deposit, other asset or price is not a BTC budget.
function explicitOrderBudget(q:string,asset:MarketAsset|undefined):OrderBudget|undefined {
 if(!asset||asset.kind!=='crypto')return;
 const name=asset.symbol==='BTC'?'(?:BTC|bitcoin)':asset.symbol;
 const currency='(?:MYR|RM|USD|IDR|SGD|EUR|GBP)';
 const amount='(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\\.[0-9]{1,2})?';
 const cash='(?:('+currency+')\\s*('+amount+')|('+amount+')\\s*('+currency+'))';
 const re=new RegExp('\\b(?:buy|purchase|beli)\\s+'+name+'\\s+(?:for|worth|senilai|sebesar|sebanyak)\\s+'+cash+'\\b','i');
 const m=re.exec(q);
 if(!m)return;
 const value=Number((m[2]??m[3]).replace(/,/g,'')),code=(m[1]??m[4]).toUpperCase();
 if(!Number.isFinite(value)||value<.01||value>1e12)return;
 return {symbol:asset.symbol,currency:code==='RM'?'MYR':code,amount:value};
}
function decision(state:MarketState,id:boolean):MarketDecision{
 const {operation,assets}=state;
 const focused=state.focus&&assets.filter(a=>a.symbol===state.focus).length===1?state.focus:undefined;
 if(!assets.length||(operation==='entry'&&assets.length!==1&&!focused)){
  const names=assets.map(subjectLabel).join(', ');
  return {kind:'clarify',state:{...state,pending:true},message:id
   ?(names?'Aset mana yang kamu maksud: '+names+'?':'Aset atau ticker mana yang ingin kamu cek?')
   :(names?'Which asset do you mean: '+names+'?':'Which asset or ticker should I look up?')};
 }
 const prioritized=focused&&operation==='entry'?[...assets.filter(a=>a.symbol===focused),...assets.filter(a=>a.symbol!==focused)]:assets;
 return {kind:'market',state:{...state,pending:false},plan:{assets:prioritized.slice(0,4),timing:operation==='entry',history:operation!=='quote',id,limited:assets.length>4,...(operation==='entry'&&focused?{entrySymbol:focused}:{}),...(operation==='entry'&&state.orderBudget?{orderBudget:state.orderBudget}:{})}};
}
function simpleAssetReply(q:string):boolean{
 return /^\s*(?:and |what about |how about |kalau |kalo |bagaimana dengan )?(?:[A-Za-z0-9.$^=/\-]+(?:\s+(?:and|dan|vs|in|dalam|ke)\s+[A-Za-z0-9.$^=/\-]+)?)\s*[?!.]*$/i.test(q);
}
// Broad semantic fallback is permissible for an elliptical question or a
// market-related phrase, but not an unrelated explicit task. It is not a
// second parser for every wording: the provider supplies a validated enum.
function semanticCandidate(q:string):boolean{
 return q.length<=300&&(reference.test(q)||price.test(q)||technical.test(q)||order.test(q)||dip.test(q)||explicitMarket.test(q)||
  /\b(?:level|levels|downside|upside|chart|volatility|position|entry|strategy|buy|sell|limit|saran|strategi|level)\b/i.test(q)||
  /^\s*(?:what would you do|what do you think|any suggestions?|any ideas?|gimana menurutmu|menurut kamu)\b/i.test(q));
}
function step(question:string,state:MarketState|null,base:string,parse:ResolveAssets,language:Language,semantic?:MarketOperation):MarketDecision{
 const q=question.trim();
 const explicit=parse(q,base);
 const intent=classifyMarketIntent(q,!!explicit.length,state);
 if(intent.blocked||(semantic&&!intent.operation&&!semanticCandidate(q)))return {kind:'none',state:null};
 if(explicit.length && (intent.operation || semantic ||(state&&simpleAssetReply(q)))){
  const operation=intent.operation??semantic??state!.operation;
  const same=state?.assets.length===explicit.length&&explicit.every(a=>state.assets.some(b=>b.symbol===a.symbol));
  // Preserve all requested comparison instruments, but bind a singular
  // execution question to the instrument explicitly named in its own clause.
  const entrySubjects=operation==='entry'?q.split(/[;?!]|,\s*(?=(?:should|how|what|when|kapan|berapa|gimana|lalu))|\b(?:and|dan|then|lalu)\s+(?=(?:should|how|what|when|kapan|berapa|gimana|bagaimana)\b)/i)
   .flatMap(clause=>{const found=parse(clause,base);return found.length===1&&classifyMarketIntent(clause,true,null).operation==='entry'?[found[0].symbol]:[];}):[];
  const unique=[...new Set(entrySubjects)];
  const focus=explicit.length===1?explicit[0].symbol:unique.length===1?unique[0]:undefined;
  const orderBudget=explicitOrderBudget(q,explicit.length===1?explicit[0]:undefined)??(same?state?.orderBudget:undefined);
  return decision({assets:withCurrency(explicit,intent.currency),operation,pending:false,focus,anchorQuestion:same?state?.anchorQuestion??q:q,orderBudget},language(q));
 }
 if(!explicit.length&&(intent.operation||semantic)){
  const operation=intent.operation??semantic!;
  const subjects=state?.assets??[];
  const focused=state?.focus&&operation==='entry'?subjects.filter(a=>a.symbol===state.focus):subjects;
  return decision({assets:withCurrency(focused,intent.currency),operation,pending:false,focus:state?.focus,anchorQuestion:state?.anchorQuestion??q,orderBudget:state?.orderBudget},language(q));
 }
 // No accepted market intent or explicit reply. A different topic clears it.
 return {kind:'none',state:state&&semanticCandidate(q)?state:null};
}
export function replayMarketState(history:readonly MarketTurn[],base:string,parse:ResolveAssets,language:Language,resolveSubject?:ResolveSubject):MarketState|null{
 let state:MarketState|null=null;let preceding:string|null=null;let beforeUser:MarketState|null=null;
 // Thread history is already bounded and encrypted; never reach into another
 // thread implicitly. A failed coach reply does not erase the user objective.
 for(const t of boundedCoachHistory(history)){
  if(t.role==='user'){
   preceding=t.text;beforeUser=state;
   // Unrecognized user language is not evidence to carry an old asset through
   // private or unrelated topics.
   state=step(t.text,state,base,parse,language).state;
  }else if(t.role==='coach'&&preceding&&t.marketIntent?.reference==='active'&&Object.keys(t.marketIntent).length===2&&['entry','history','quote'].includes(t.marketIntent.operation)&&beforeUser){
   const resolved=step(preceding,beforeUser,base,parse,language,t.marketIntent.operation);
   if(resolved.kind==='market')state=resolved.state;
   preceding=null;
  }else if(t.role==='coach'&&preceding&&t.marketSubject&&resolveSubject){
   const asset=resolveSubject(t.marketSubject,preceding,base);
   if(asset){
    const detail=t.marketSubject.detail;
    state={assets:[asset],operation:detail==='timing'?'entry':detail,pending:false,anchorQuestion:preceding,focus:asset.symbol};
   }
   preceding=null;
  }
 }
 return state;
}
export function routeMarketConversation(question:string,history:readonly MarketTurn[],base:string,parse:ResolveAssets,language:Language,resolveSubject?:ResolveSubject,semantic?:MarketOperation):MarketDecision{
 const state=replayMarketState(history,base,parse,language,resolveSubject);
 return step(question,state,base,parse,language,semantic);
}
