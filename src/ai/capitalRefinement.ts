// An operation on an active contribution, not a new financial amount.
// Closed vocabulary and explicit topic boundaries keep private calculations
// distinct from order prices, bills, general education, and cloud requests.
export type CapitalRefinement =
 | {kind:'round'; increment?:number}
 | {kind:'summary'};

export function capitalRefinement(question:string):CapitalRefinement|null {
 const q=question.trim().toLowerCase().replace(/[?!.,]+$/,'').replace(/\s+/g,' ');
 if(!q||q.length>180||/\b(?:btc|bitcoin|crypto|price|harga|quote|order|bill|rent|salary|spend|expense|tax|electricity|gaji|pengeluaran|tagihan|sewa)\b/.test(q))return null;
 const polite=q.replace(/^(?:(?:please|can you|could you|would you|tolong|bisa|boleh)\s+)+/,'').replace(/\s+(?:please|dong|ya)$/,'');
 const round=/^(?:(?:round(?:ed)?(?:\s+(?:up\s*\/\s*down|up or down|up and down|up|down|off))?|bulatkan|dibulatkan|pembulatan)(?:\s+(?:it|them|off|the|these|those|values?|amounts?|numbers?|allocation|allocations?|deposit|deposits?|contribution|nominal(?:nya)?|angka(?:nya)?|nilai(?:nya)?|alokasi(?:nya)?|hasil(?:nya)?|ke|to|nearest|a|the nearest|whole|ringgit|sen|integer|number|rm|myr))*|give me (?:some )?round numbers|make (?:it|the amounts|the numbers|the values) (?:round|easier to transfer|easier to pay|nice and round)|buat(?:kan)? (?:angka|nominal)(?:nya)? (?:bulat|lebih mudah))$/;
 const increment=polite.match(/\s+(?:(?:to|ke)\s+)?(?:the\s+)?(?:nearest\s+|kelipatan\s+)?(?:rm\s*|myr\s*)?(\d+(?:\.\d{1,2})?)\s*(?:myr|rm|ringgit)?$/);
 const body=(increment?polite.slice(0,increment.index).trim():polite)
  .replace(/\s+(?:based on|using|from|sesuai|berdasarkan)\s+(?:your |the |my |saran |rekomendasi )?(?:previous |last |earlier )?(?:suggestion|recommendation|plan|allocation|amounts|saran|rekomendasi|rencana|alokasi)(?: you (?:gave|suggested|recommended)| sebelumnya| tadi)?$/,'')
  .replace(/\s+(?:you (?:gave|suggested|recommended)|yang kamu (?:sarankan|rekomendasikan))$/,'');
 if(round.test(body)){
  const n=increment?Number(increment[1]):/\b(?:whole|integer|ringgit|satuan)\b/.test(body)?1:undefined;
  if(n!==undefined&&(!Number.isFinite(n)||n<.01||n>1e12))return null;
  return {kind:'round',...(n===undefined?{}:{increment:n})};
 }
 if(/^(?:(?:just|only) (?:give|show|tell|list) me (?:the )?(?:amounts?|numbers?|allocations?|deposit amounts?)|(?:just|only) (?:the )?(?:amounts?|numbers?|allocations?|deposit amounts?)|(?:summari[sz]e|simplify)(?: (?:it|this|that|the plan|the allocation|the amounts|the answer))?|make (?:it|this|the answer) (?:shorter|simpler|more concise)|what (?:should i do(?: now)?|next)|so (?:how|what)|how much (?:for each|each)|berapa masing-masing|jadi (?:gimana|bagaimana)|(?:ringkas(?:kan)?|singkat(?:kan)?)(?: (?:ini|itu|jawabannya|alokasinya))?|(?:cukup|kasih|beri) nominal(?:nya)?(?: saja| aja)?)$/.test(polite))return {kind:'summary'};
 return null;
}

/** Balanced whole-unit apportionment. The total is authoritative in cents.
 * Never round every destination up independently or add to zero allocations.
 * A non-divisible total leaves one disclosed residual, not missing money. */
export function practicalAllocation(values:readonly number[],total:number,increment?:number):{amounts:number[];step:number;remainder:number}{
 const cents=Math.round(total*100);
 const step=Math.max(1,Math.round((increment??1)*100));
 const positive=values.map((v,i)=>({i,raw:v*100})).filter(v=>v.raw>0);
 const allocations=values.map(()=>0);
 if(!positive.length)return {amounts:allocations,step:step/100,remainder:cents/100};
 const units=Math.floor(cents/step);
 const remainder=cents-units*step;
 const sum=positive.reduce((s,v)=>s+v.raw,0);
 const ranks=positive.map(v=>{const quota=v.raw/sum*units;const floor=Math.floor(quota);allocations[v.i]=floor*step;return {...v,rem:quota-floor};}).sort((a,b)=>b.rem-a.rem||b.raw-a.raw||a.i-b.i);
 const allocated=allocations.reduce((s,v)=>s+v,0);
 const missing=(units*step-allocated)/step;
 for(let i=0;i<missing;i++)allocations[ranks[i%ranks.length].i]+=step;
 // Give any indivisible cents to the destination furthest below its exact
 // target. Never allocate to a destination that originally had no deposit.
 if(remainder>0){
  const recipient=[...positive].sort((a,b)=>(b.raw-allocations[b.i])-(a.raw-allocations[a.i])||a.i-b.i)[0];
  allocations[recipient.i]+=remainder;
 }
 return {amounts:allocations.map(v=>v/100),step:step/100,remainder:remainder/100};
}
