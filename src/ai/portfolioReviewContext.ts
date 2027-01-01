// Scope ("my investments") is separate from purpose ("review", "stress", "add
// money"). A clarification fills a missing slot; it must not invent a new task.
type Turn={role:string;text:string};
type Frame={purpose:'review'|'resilience';scope:'general'|'unspecified'|'investments'};
const asset=/\b(?:portfolios?|portofolios?|portofolioku|investments?|investasi(?:ku)?|pelaburan|holdings?|aset(?:ku)?|invested assets|portfolio positions)\b/i;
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
const clean=(q:string)=>q.trim().replace(/[.,!?]+/g,' ').replace(/\s+/g,' ').trim();
function advance(q:string,prior:Frame|null):Frame|null{
 const s=clean(q);
 if(!s||spending.test(s)||order.test(s))return null;
 if(scopeWords.test(s)&&asset.test(s))return {scope:'investments',purpose:prior?.purpose??'review'};
 const withoutNegatedContribution=s.replace(/\b(?:not (?:asking|talking) about|don['’]t want to|do not want to|bukan(?: soal)?|bukan mau)\s+(?:(?:a|an|new|another)\s+)*(?:contribut\w*|deposit\w*|invest(?:ing)?|top[ -]?up|setor\w*)\b/gi,' ');
 if(changeMoney.test(withoutNegatedContribution)||(/\b(?:allocate|split|distribute|investasi|alokasikan)\b/i.test(s)&&amount.test(s)))return null;
 if(risk.test(s)){
  if(own.test(s)&&(asset.test(s)||mix.test(s)||personalReference.test(s)&&!!prior||prior?.purpose==='resilience'))
   return {purpose:'resilience',scope:'investments'};
  if(!own.test(s)&&(market.test(s)||asset.test(s)))return {purpose:'resilience',scope:'general'};
 }
 if(prior?.purpose==='resilience'&&(personalReference.test(s)||own.test(s)&&(mix.test(s)||asset.test(s))&&(review.test(s)||/\b(?:what about|how about|gimana dengan|bagaimana dengan)\b/i.test(s))))
  return {purpose:'resilience',scope:'investments'};
 if(own.test(s)&&mix.test(s)&&review.test(s))return {scope:asset.test(s)?'investments':'unspecified',purpose:'review'};
 return null; // unrelated user turns close the frame; never cross threads
}
export function resolvePrivatePortfolioReview(q:string,history:readonly Turn[]):'resilience'|'review'|null{
 let prior:Frame|null=null;
 for(const t of history.filter(t=>t.role==='user').slice(-8))prior=advance(t.text,prior);
 const current=advance(q,prior);
 if(current?.scope!=='investments')return null;
 if(current.purpose==='resilience')return 'resilience';
 // Plain "check my allocation" during a deposit keeps the existing deposit
 // planner; explicit current-state reviews and scope-only answers do not.
 return (scopeWords.test(clean(q))&&asset.test(q))||freshCurrent.test(q)?'review':null;
}
