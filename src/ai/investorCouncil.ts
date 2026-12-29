import { attachCoachReadingIds, source } from './coachKnowledge';
import { eligibleInvestmentHoldings } from './localCapitalDeployment';
import { effectiveAssetClass } from '../insights/rebalance';
import { formatMoney } from '../domain/enums';
import { FAMED_STRATEGIES } from '../domain/types';
import type { CoachContext } from './coach';
// Model perspectives are selected only when useful. These are editorial
// descriptions of documented principles, not simulations of real people.
const lenses=[
 {key:'buffett',name:'Warren Buffett',re:/\b(?:buffett?|berkshire|intrinsic value)\b/i,ids:['buffett','berkshire-owner'],en:'Value and compounding: focus on durable cash generation, price versus value and low expenses. That is not the same as buying a token merely because its price fell.',id:'Nilai dan compounding: perhatikan kemampuan menghasilkan kas, harga dibanding nilai, dan biaya rendah. Harga token yang turun bukan otomatis murah.'},
 {key:'munger',name:'Charlie Munger',re:/\b(?:munger|mental models?|circle of competence)\b/i,ids:['munger-berkshire'],en:'Quality and inversion: ask what could go wrong, whether you understand the business, and whether ignoring a risk would permanently damage capital.',id:'Kualitas dan inversion: pikirkan apa yang bisa gagal, apakah kamu memahami asetnya, dan apakah risiko itu dapat merusak modal secara permanen.'},
 {key:'graham',name:'Benjamin Graham',re:/\b(?:graham|margin of safety)\b/i,ids:['graham'],en:'Leave a margin for mistakes in valuation assumptions rather than trusting an exact estimate.',id:'Sisakan margin terhadap kesalahan valuasi, jangan bergantung pada satu estimasi.'},
 {key:'dalio',name:'Ray Dalio',re:/\b(?:dalio|bridgewater|all weather)\b/i,ids:['dalio','sec-alloc'],en:'Macro diversification: test exposure to growth and inflation shocks rather than relying on one scenario. The institutional All Weather approach is not automatically appropriate for an individual.',id:'Diversifikasi makro: uji dampak perubahan pertumbuhan dan inflasi, jangan bertumpu pada satu skenario. Strategi institusi tidak otomatis sesuai untuk individu.'},
 {key:'marks',name:'Howard Marks',re:/\b(?:marks|oaktree)\b/i,ids:['marks'],en:'Risk and cycles: the objective is not to predict the next turning point. Ask whether prospective returns reward the downside risk and whether you can survive a bad outcome.',id:'Risiko dan siklus: tujuannya bukan menebak puncak atau dasar pasar. Tanyakan apakah peluang return sebanding dengan risiko dan apakah kamu sanggup menghadapi skenario buruk.'},
 {key:'saylor',name:'Michael Saylor',re:/\b(?:saylor|microstrategy)\b/i,ids:['saylor'],en:'Bitcoin treasury thesis: long-term exposure to scarce digital assets. His corporate financing and concentrated holdings are a different risk profile from a household portfolio; this is an interested perspective, not a promise of returns.',id:'Tesis Bitcoin: eksposur jangka panjang terhadap aset digital langka. Pendanaan dan konsentrasi bisnisnya berbeda dari portofolio rumah tangga; ini perspektif pihak berkepentingan, bukan jaminan return.'},
 {key:'cz',name:'CZ (Changpeng Zhao)',re:/\b(?:cz|changpeng zhao|binance founder)\b/i,ids:['cz'],en:'Exchange and ecosystem risk: look beyond price to reserves, custody, liquidity and leverage. An operator’s statements do not establish that an exchange is safe or compliant.',id:'Risiko bursa dan ekosistem: tinjau cadangan, custody, likuiditas dan leverage. Pernyataan pengelola tidak membuktikan bursa pasti aman atau patuh.'},
 {key:'armstrong',name:'Brian Armstrong',re:/\b(?:armstrong|coinbase founder)\b/i,ids:['armstrong'],en:'Utility and adoption: assess whether a network solves a genuine financial problem. Adoption and token investment returns are different things; Coinbase has an economic interest in the industry.',id:'Utilitas dan adopsi: tanyakan apakah jaringan menyelesaikan masalah finansial nyata. Adopsi berbeda dari return token; Coinbase memiliki kepentingan bisnis di industri ini.'}
] as const;
const crypto=/\b(?:bitcoin|btc|crypto|kripto|blockchain|token|ethereum|eth)\b/i;
const market=/\b(?:recession|inflation|growth|macro|inflasi|resesi|ekonomi|market cycle)\b/i;
const council=/\b(?:investor council|investment council|billionaire insights?|billionaire perspectives?|sudut pandang investor|perspektif investor|pandangan miliarder|prinsip miliarder)\b/i;
const compare=/\b(?:compare|versus|vs|difference|perspective|insights?|principles?|think|teach|say|view|menurut|prinsip|bandingkan|pandangan|perspektif)\b/i;
const isId=(q:string)=>/\b(?:apa|menurut|bagaimana|prinsip|bandingkan|gimana|pandangan|risiko|miliarder)\b/i.test(q);
export function answerInvestorCouncil(question:string,ctx?:CoachContext):string|null{
  const explicit=council.test(question),named=lenses.filter(l=>l.re.test(question));
  if(!explicit&&(!named.length||!compare.test(question)))return null;
  // Personal account and urgent transactional queries still need the local
  // ledger/actual financial situation, not a generic celebrity opinion.
  if(/\b(?:my balance|saldo saya|buy now|sell now|execute|place (?:an )?order|beli sekarang|jual sekarang)\b/i.test(question))return null;
  const id=isId(question),selected=new Set(named.map(l=>l.key));
  if(explicit&&selected.size===0){
    for(const k of (crypto.test(question)?['buffett','saylor','cz','armstrong']:market.test(question)?['dalio','marks','buffett']:['buffett','munger','dalio','marks']))selected.add(k as typeof lenses[number]['key']);
  }
  const chosen=lenses.filter(l=>selected.has(l.key)),hasCrypto=crypto.test(question)||chosen.some(l=>['saylor','cz','armstrong'].includes(l.key));
  const ids:string[]=chosen.flatMap(l=>[...l.ids]).filter(k=>source(k));
  if(hasCrypto)ids.unshift('sec-crypto','sec-custody');
  let reply=id?'Kalau aku menilai ini dari beberapa sudut pandang investor, aku akan pisahkan tesis investasinya dari risiko yang benar-benar bisa kamu tanggung.':'I would separate the investment thesis from the downside you can actually afford to bear. Here are the relevant investor perspectives.';
  if(ctx&&/\b(?:my|our|aku|saya|portofolioku)\b/i.test(question)&&/\b(?:portfolio|portofolio|allocation|alokasi|holding)\b/i.test(question)){
    const data=eligibleInvestmentHoldings(ctx);
    if(data){
      const total=data.inputs.reduce((n,h)=>n+h.valueBase,0),base=ctx.prefs.baseCurrency;
      const value=formatMoney(total,base,{locale:id?'id-ID':'en-US'});
      reply=id?`Portofolio investasi yang tercatat sekitar **${value}**; aku akan membandingkan prinsip mereka dengan komposisimu, bukan meniru portfolio mereka.`:`Your recorded eligible investments total **${value}**. I’d apply the useful principles to your allocation, rather than copy either investor’s trades.`;
      if(hasCrypto&&total>0){
        const cryptoWeight=data.inputs.filter(h=>effectiveAssetClass(h.symbol,h.assetClass)==='crypto').reduce((n,h)=>n+h.valueBase,0)/total*100;
        const selectedStrategy=ctx.prefs.coachStrategy;
        const weights:Record<string,number>|undefined=selectedStrategy&&selectedStrategy!=='custom'&&Object.prototype.hasOwnProperty.call(FAMED_STRATEGIES,selectedStrategy)?FAMED_STRATEGIES[selectedStrategy as keyof typeof FAMED_STRATEGIES].allocation:ctx.prefs.targetAllocation;
        const weightSum=Object.values(weights??{}).filter(v=>Number.isFinite(v)&&v>=0).reduce((n,v)=>n+v,0);
        const target=weights&&weightSum>0&&Object.values(weights).every(v=>Number.isFinite(v)&&v>=0)?100*(weights.crypto??0)/weightSum:null;
        reply+=' '+(id?`Eksposur kriptomu sekarang **${cryptoWeight.toFixed(1)}%**.`:`Your current crypto exposure is **${cryptoWeight.toFixed(1)}%**.`);
        if(target!==null){
          reply+=' '+(id?`Target tersimpan ${target.toFixed(1)}%.`:`Your saved target is ${target.toFixed(1)}%.`);
          if(cryptoWeight-target>=.5)reply+=' '+(id?'Saat ini di atas target: sebelum menambah, pertimbangkan apakah ingin mempertahankan risiko ekstra tersebut.':'That is above your target: before adding more, decide whether you intentionally want that extra concentration risk.');
          else if(target-cryptoWeight>=.5)reply+=' '+(id?'Saat ini di bawah target yang kamu pilih.':'That is below your chosen target.');
        }
      }
      if(data.stale||data.statement)reply+=' '+(id?'Nilai dapat memakai estimasi atau harga terakhir.':'Some values use last-known or estimated prices.');
    }else reply+=' '+(id?'Valuasi portofoliomu belum lengkap, jadi aku tidak akan menebak exposure kamu.':'Your portfolio valuation is incomplete, so I won’t guess your exposure.');
  }
  for(const lens of chosen)reply+='\n\n**'+lens.name+'**\n'+(id?lens.id:lens.en);
  if(chosen.length>1)reply+='\n\n**'+(id?'Kesimpulanku':'My synthesis')+'**\n'+(hasCrypto?(id?'Pandangan mereka berbeda soal nilai aset digital. Gunakan analisis utilitas dan permintaan bersama disiplin valuasi, cek risiko custody, konsentrasi dan volatilitas. Jangan samakan tesis bisnis dengan rekomendasi pribadi.':'Their theses can disagree about digital-asset value. Combine adoption and utility analysis with valuation discipline, concentration, custody and volatility checks; do not copy a corporate treasury or assume price appreciation.'):(id?'Mereka sama-sama menghargai disiplin risiko, tetapi memakai lensa berbeda. Pilih pendekatan yang cocok dengan horizon, tujuan, kebutuhan likuiditas, dan kemampuan menanggung rugi, bukan sekadar nama investor.':'They share risk discipline but use different lenses. Start with your goals, horizon, liquidity and ability to bear losses, rather than following a famous investor blindly.'));
  else reply+='\n\n'+(id?'Ini prinsip dari sumber yang tercatat, bukan opini mereka tentang portfolio kamu saat ini.':'This is a documented principle, not their opinion about your personal portfolio today.');
  return attachCoachReadingIds(reply,ids);
}
