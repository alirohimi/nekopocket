import {boundedCoachHistory} from './privateThread';
// Scope ("my investments") is separate from purpose ("review", "stress", "add
// money"). A clarification fills a missing slot; it must not invent a new task.
type Turn={role:string;text:string};
type Purpose='review'|'resilience'|'overview';
type Scope='general'|'unspecified'|'investments';
type Goal='retirement'|'long-term'|'home'|'education';
type Frame={purpose:Purpose;scope:Scope;response?:'recommendations';refinement?:'goal'|'horizon';goal?:Goal;years?:number;language?:'id'|'en'};
const improve=/\b(?:improv\w*|suggestions?|recommend\w*|adjust\w*|changes?|better|what should (?:i|we) do|what (?:can|could) (?:i|we) do|(?:di)?perbaik\w*|saran|sebaiknya|ubah|kurangi|tingkatkan|cadangan|menambah)\b/i;
const follow=/^(?:so(?: what| how)?|then(?: what| how)?|now what|what next|what does that mean|how so|how\??|why|what should (?:i|we) (?:do(?: now)?|improve|change)|what (?:can|could) (?:i|we) (?:do|improve|change)|what would you (?:do|change|recommend)|(?:any|your) (?:suggestions?|recommendations?|advice|improvements?)|(?:how can i|how to|can i) improve(?: it| this)?|(?:how|what) about (?:it|this|that)|terus(?: sebaiknya)?(?: gimana| bagaimana)?|(?:jadi )?(?:gimana|bagaimana)(?: dong| nih| ya)?|(?:apa|ada) saran|apa yang harus saya lakukan)$/i;
const goalPatterns:Record<Goal,RegExp>={
 retirement:/\b(?:retire(?:ment)?|pension|pensiun|persaraan)\b/i,
 'long-term':/\b(?:long[ -]term|jangka panjang)\b/i,
 home:/\b(?:home (?:purchase|deposit)|buy a house|beli rumah|beli rumah sendiri)\b/i,
 education:/\b(?:education fund|college fund|dana pendidikan)\b/i,
};
const goalAnswer=/^(?:(?:overall|basically|actually|essentially)\s+)?(?:(?:(?:it|all(?: of (?:this|it|these|them))?|this(?: money| portfolio| fund)?|everything(?: here| we discussed)?|these(?: assets| funds| investments)?|they|my (?:(?:overall|whole|entire|investment|total)\s+)*(?:goal|portfolio|investments|assets|funds)|our goal) (?:is|are|will be)|(?:i|we) (?:am|are) (?:saving|planning)|(?:i|we) (?:plan to |will |want to )?retire|i['’]m (?:saving|planning)|my goal is|for|untuk|semua(?:nya)?|tujuan(?: saya| aku)?)\b|(?:retirement|pension|dana pensiun|pensiun|long[ -]term|jangka panjang)\b)/i;
const horizonAnswer=/^(?:in |about |around |another |in about |in around |for |within |sekitar |dalam |lagi )?(\d{1,2})\s*(?:years?|tahun)(?: (?:away|from now|lagi|until retirement))?$/i;
const lang=(q:string,prior?:Frame|null):'id'|'en'=>/\b(?:saya|aku|tolong|kalau|jika|cek|yang|pelaburan|tahan|saham|portofolioku|gimana|bagaimana|sebaiknya|semua|tahun|pensiun|dana)\b/i.test(q)?'id':prior?.language??'en';
export type PortfolioReviewFrame=Frame;
const asset=/\b(?:portfolios?|portofolios?|portofolioku|investments?|investasi(?:ku)?|pelaburan|holdings?|assets?|aset(?:ku)?|invested assets|portfolio positions)\b/i;
const mix=/\b(?:allocations?|mix|composition|weights?|holdings?|positions?|alokasi|komposisi|peruntukan|agihan)\b/i;
const own=/\b(?:my|mine|our|ours|me|i|aku|saya|kami|punyaku|milikku|portofolioku|asetku|investasiku)\b/i;
const risk=/\b(?:crash(?:es|ed)?|surviv\w*|resilien\w*|downturn|sell[ -]?off|bear market|recession|drawdown|stress[ -]?test|weather|withstand|hold up|defensiv\w*|risk(?:y|s)?|volatile|vulnerab\w*|safe enough|aman|bertahan|tahan|risiko|anjlok|jatuh|merosot|kemelesetan)\b/i;
const market=/\b(?:market|stocks?|stocks and bonds|investors?|pasar|pasaran|saham)\b/i;
const review=/\b(?:check|review|assess|evaluate|analyse|analyze|show|see|current|actual|existing|good enough|cek|periksa|lihat|sekarang|saat ini|semasa|semak|cukup|tinjau)\b/i;
const freshCurrent=/\b(?:current|actual|existing|today.s|saat ini|sekarang|semasa)\b/i;
const spending=/\b(?:spending|expenses?|rent|groceries|income|salary|pengeluaran|belanja|gaji|sewa|perbelanjaan)\b/i;
const changeMoney=/\b(?:deposit\w*|contribut\w*|invest(?:ing)?|top[ -]?up|new (?:money|capital)|buy|sell|setor\w*|tambah dana|beli|jual|dca|rebalance|rebalancing)\b/i;
const order=/\b(?:quote|price|profits?|pnl|returns?|performance|history|worth|balance|harga|saldo|keuntungan|riwayat)\b/i;
const amount=/\d|\b(?:rm|myr|usd|idr|ringgit|rupiah)\b/i;
const scopeWords=/^(?:(?:yes|yeah|yep|the|it's|its|i mean|i meant|i'm referring to|i mean the|just|my|mine|our|current|investment|investments|investing|portfolio|portofolio|pelaburan|holdings|allocation|one|please|ya|iya|yang|maksudku|maksud saya|investasi|portofolioku|saya|aku|alokasi|aset|saja|aja)\s*)+$/i;
const personalReference=/\b(?:mine|ours|my own|punyaku|milikku|my case|for me)\b/i;
// Whole-portfolio reviews are a distinct read-only task from allocation/deposit
// planning and from specific facts (price, P&L, fees, history, etc.). Anchor
// the subject so unrelated questions that merely mention a portfolio stay out.
const wholePortfolio=String.raw`(?:(?:overall|whole|entire|current|investment|total|recorded)\s+)*(?:(?:portfolios?|portofolios?)(?:\s+(?:holdings|assets))?|investments?|holdings|assets)`;
const polite=String.raw`(?:(?:please|(?:could|can|would) (?:you|u)(?: please)?|(?:you|u) can|i (?:want|need|would like) (?:you|u) to)\s+)*`;
const summary=String.raw`(?:(?:an?|the)\s+)?(?:(?:full|complete|overall|detailed|quick|brief)\s+)*(?:overview|summary|review|breakdown)`;
const ownedSubject=String.raw`(?:my|our)\s+${wholePortfolio}`;
const overviewEn=new RegExp(String.raw`^${polite}(?:(?:check|review|assess|evaluate|analyse|analyze|show|inspect|look at|take a look at)\s+(?:me\s+)?${ownedSubject}|(?:give|show)\s+me\s+${summary}\s+of\s+${ownedSubject}|${summary}\s+of\s+${ownedSubject}|how (?:is|are)\s+${ownedSubject}(?:\s+doing)?|how (?:does|do)\s+${ownedSubject}\s+look|what (?:is|are)\s+${ownedSubject})(?:\s+and\s+tell me how (?:it|they) (?:looks?|is doing|are doing))?\s*(?:please|for me)?$`,'i');
const overviewId=/^(?:(?:tolong|boleh|bisa|coba|minta)\s+)*(?:cek|check|semak|review|lihat|periksa|tinjau|analisa|analisis|evaluasi|ringkas)\s+(?:(?:keseluruhan|semua|total|seluruh)\s+)*(?:(?:portofolio|portfolio|investasi|pelaburan|aset)(?:ku| saya| aku| kami)?)(?:\s+(?:investasi|pelaburan|keseluruhan|saya|aku|kami|sekarang|saat ini))*$/i;
const isOverview=(s:string)=>overviewEn.test(s)||overviewId.test(s)&&own.test(s.replace(/(?:portofolio|portfolio|investasi|pelaburan|aset)ku\b/gi,'aku'));
const clean=(q:string)=>q.trim().replace(/\b(?:portifolio|portifolios|portofolio|portofolios|porfolio|porfolios)\b/gi,m=>m.toLowerCase().endsWith('s')?'portfolios':'portfolio').replace(/[.,!?]+/g,' ').replace(/\s+/g,' ').trim();
function advance(q:string,prior:Frame|null):Frame|null{
 const s=clean(q);
 if(!s)return null;
 const active=prior?.scope==='investments'?{...prior,refinement:undefined}:null;
 const update=(frame:Frame):Frame=>({...frame,language:lang(q,prior)});
 const goal=Object.entries(goalPatterns).find(([,pattern])=>pattern.test(s))?.[0] as Goal|undefined;
 const horizon=s.match(horizonAnswer),statedHorizon=s.match(/\b(?:in|dalam|sekitar) (\d{1,2})\s*(?:years?|tahun)\b/i);
 if(active&&goal&&goalAnswer.test(s)&&!/[,;]\s*(?:what|how|why|when|which|apa|kenapa|bagaimana)\b/i.test(q)&&!/\b(?:rules|definition|guidelines|tax|regulations?|laws?|how to|buy|sell|beli|jual|deposit|contribution|dca|not for|bukan untuk)\b/i.test(s)&&!/^(?:what|how|which|why|apa|bagaimana)\b/i.test(s)&&!spending.test(s)&&!order.test(s))
  return update({...active,response:'recommendations',refinement:'goal',goal,years:statedHorizon?Number(statedHorizon[1]):active.goal===goal?active.years:undefined});
 if(active&&horizon&&Number(horizon[1])>0)
  return update({...active,response:'recommendations',refinement:'horizon',years:Number(horizon[1])});
 if(spending.test(s)||order.test(s))return null;
 if(active&&(follow.test(s)||/^(?:is (?:it|that|this) (?:safe|good) enough|(?:is|will) (?:it|that|this) (?:safe|survive|hold up)|apakah (?:ini|itu) (?:aman|cukup))$/i.test(s)))return update({...active,response:'recommendations'});
 if(scopeWords.test(s)&&asset.test(s))return update({...active,scope:'investments',purpose:prior?.purpose??'review'});
 const withoutNegatedContribution=s.replace(/\b(?:not (?:asking|talking) about|don['’]t want to|do not want to|bukan(?: soal)?|bukan mau)\s+(?:(?:a|an|new|another)\s+)*(?:contribut\w*|deposit\w*|invest(?:ing)?|top[ -]?up|setor\w*)\b/gi,' ');
 if(changeMoney.test(withoutNegatedContribution)||(/\b(?:allocate|split|distribute|investasi|alokasikan)\b/i.test(s)&&amount.test(s)))return null;
 if(own.test(s)&&(asset.test(s)||mix.test(s))&&improve.test(s))
  return update({...active,scope:'investments',purpose:active?.purpose??'review',response:'recommendations',goal:goal??active?.goal,years:statedHorizon?Number(statedHorizon[1]):active?.years});
 if(risk.test(s)){
  if(own.test(s)&&(asset.test(s)||mix.test(s)||personalReference.test(s)&&!!prior))
   return update({...active,purpose:'resilience',scope:'investments',response:undefined});
  if(!own.test(s)&&(market.test(s)||asset.test(s)))return update({purpose:'resilience',scope:'general'});
 }
 if(isOverview(s))return {...active,purpose:'overview',scope:'investments',response:undefined,language:overviewId.test(s)?'id':'en'};
 if(prior?.purpose==='resilience'&&(personalReference.test(s)||own.test(s)&&(mix.test(s)||asset.test(s))&&(review.test(s)||/\b(?:what about|how about|gimana dengan|bagaimana dengan)\b/i.test(s))))
  return update({...active,purpose:'resilience',scope:'investments',response:undefined});
 if(own.test(s)&&mix.test(s)&&review.test(s))return update({scope:asset.test(s)?'investments':'unspecified',purpose:'review'});
 return null; // unrelated user turns close the frame; never cross threads
}
export function resolvePortfolioReviewFrame(q:string,history:readonly Turn[]):PortfolioReviewFrame|null{
 let prior:Frame|null=null;
 for(const t of boundedCoachHistory(history).filter(t=>t.role==='user'))prior=advance(t.text,prior);
 const current=advance(q,prior);
 if(current?.scope!=='investments')return null;
 if(current.response==='recommendations'||current.purpose==='resilience'||current.purpose==='overview')return current;
 // Plain "check my allocation" during a deposit keeps the existing deposit
 // planner; explicit current-state reviews and scope-only answers do not.
 return (scopeWords.test(clean(q))&&asset.test(q))||freshCurrent.test(q)?current:null;
}

export function resolvePrivatePortfolioReview(q:string,history:readonly Turn[]):'resilience'|'review'|'overview'|null{
 const frame=resolvePortfolioReviewFrame(q,history);
 return frame?.response==='recommendations'?'resilience':frame?.purpose??null;
}
