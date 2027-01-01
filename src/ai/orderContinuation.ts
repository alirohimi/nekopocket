import type {AgentPurpose} from '../../supabase/functions/neko-ai/hybridAgent.mjs';
// Only used as a safety invariant and offline fallback, not as the primary
// semantic planner. It separates an explicit UI procedure from recomputation.
export function fallbackOrderPurpose(q:string,hasOrder:boolean):AgentPurpose|null{
 const instruction=/\b(?:how (?:to|do i|can i|should i)|where (?:do i|can i)|steps?|walk me through|bagaimana|gimana|cara|langkah)\b/i.test(q);
 const action=/\b(?:input|enter|fill|click|tap|place|set|cancel|navigate|masukk?an|masukkin|isi|klik|pasang|batalkan)\b/i.test(q);
 const order=/\b(?:limit|order|trade|trading|exchange|hata|pesanan|bursa|pesan)\b/i.test(q);
 const explicitNewPrice=/\b(?:what price|which price|at what price|new (?:price|level)|different (?:price|level)|lower (?:price|level)|higher (?:price|level)|harga berapa|harga baru)\b/i.test(q);
 if(instruction&&action&&(order||hasOrder)&&!explicitNewPrice&&
   (/\b(?:input|fill|click|tap|cancel|navigate|masukkan|masukkin|isi|klik|batalkan)\b/i.test(q)||/\b(?:on|in|at|via|di)\s+(?:hata|the app|the exchange|app|bursa|platform)\b/i.test(q)||/\b(?:place|cancel)\s+(?:a |the |this |these |my )?(?:buy |limit |market )?orders?\b/i.test(q)))return 'order_instructions';
 if(hasOrder&&/^(?:why|kenapa|mengapa|explain)[?!.]*$/i.test(q.trim()))return 'order_explain';
 if(hasOrder&&/\b(?:why|kenapa|mengapa|explain)\b/i.test(q)&&/\b(?:those|these|previous|three|levels|prices|tadi|harga|it)\b/i.test(q)&&!explicitNewPrice)return 'order_explain';
 if(hasOrder&&/\b(?:how many|how much|quantity|amount|berapa)\b/i.test(q)&&/\b(?:BTC|bitcoin|coins?|units?|quantity|jumlah|unit)\b/i.test(q)&&!explicitNewPrice)return 'order_quantity';
 if(/\b(?:compare|versus|vs\.?|difference|bandingkan|beda)\b/i.test(q)&&/\blimit\b/i.test(q)&&/\b(?:market|instant)\b/i.test(q))return 'order_compare';
 return null;
}
