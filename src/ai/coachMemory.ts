// Search only the unlocked user's encrypted chat threads supplied by the caller.
// No persistence outside the vault, network, or inferred financial facts.
import type { CoachThread, CoachMessage } from '../domain/types';
import { capitalDeploymentRequest } from './localCapitalDeployment';

type ThreadHit = { threadId:string; title:string; at:number; user:string; reply?:string; score:number };
type Turn = Pick<CoachMessage,'role'|'text'>;
const words=(s:string)=>s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)??[];
const stop=new Set('a an the i my me you your we us our did do does what when where how about can could please last old previous past before earlier know remember recall conversation conversations chat chats discuss discussed discussion talk talked said say tell me of for to and in on is was it aku saya kita saya kamu apa kapan gimana bagaimana tentang soal yang pernah sebelumnya dulu ingat mengingat bahas pembahasan diskusi obrolan percakapan terakhir lagi tolong pernah dengan dan di dari'.split(' '));
const aliases:Record<string,string>={portofolio:'portfolio',alokasi:'allocation',investasi:'investment',invest:'investment',deposit:'deposit',setor:'deposit',setoran:'deposit',kripto:'crypto',bitcoin:'btc',btc:'btc',pengeluaran:'spending',expenses:'spending',belanja:'spending',utang:'debt',hutang:'debt',sewa:'rent'};
const terms=(s:string)=>new Set(words(s).filter(w=>w.length>1&&!stop.has(w)).map(w=>aliases[w]??w));
const indonesian=(q:string)=>/\b(?:aku|saya|ingat|sebelumnya|dulu|percakapan|bahas|berapa|gimana|tolong|lanjut)\b/i.test(q);
const historical=(q:string)=>/\b(?:remember|recall|what did (?:we|i|you)|what was (?:our|my) (?:discussion|plan)|previous (?:chat|conversation|discussion)|past (?:chat|conversation|discussion)|chat history|ingat|pernah (?:bahas|bilang|diskusi)|pembahasan sebelumnya|percakapan (?:lama|sebelumnya)|obrolan (?:lama|sebelumnya))\b/i.test(q);
const continuation=(q:string)=>/\b(?:continue|resume|revisit|carry on|lanjut(?:kan)?|teruskan)\b/i.test(q)&&/\b(?:previous|past|last|sebelumnya|lama|kemarin)\b/i.test(q)&&/\b(?:deposit|investment|investing|capital|allocation|portfolio|setor|investasi|modal|alokasi|portofolio)\b/i.test(q);
const safe=(s:string,max=480)=>s.replace(/\[\[NEKO_READING:[^\]\r\n]*\]\]/g,'').replace(/[\r\n\u0000-\u001f]+/g,' ').replace(/[|*#<>`]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const valid=(m:CoachMessage,now:number)=>typeof m.text==='string'&&m.text.trim().length>0&&Number.isFinite(m.at)&&m.at<=now;
export function retrieveCoachMemory(question:string,threads:readonly CoachThread[],activeThread:string,now:number):ThreadHit[]{
  const wanted=terms(question);
  if(!wanted.size)return [];
  const hits:ThreadHit[]=[];
  // Each persisted thread is already bounded. Rank relevant user statements,
  // not model replies that may have been wrong, then attach the replied text.
  for(const thread of threads){
    const messages=thread.messages??[];
    for(let i=0;i<messages.length;i++){
      const msg=messages[i];
      if(msg.role!=='user'||!valid(msg,now))continue;
      const next=messages[i+1];
      const userWords=terms(msg.text),titleWords=terms(thread.title);
      const replyWords=next?.role==='coach'&&valid(next,now)?terms(next.text):new Set<string>();
      let score=0,matched=0;
      for(const term of wanted){if(userWords.has(term)){score+=4;matched++;}else if(titleWords.has(term)){score+=2;matched++;}else if(replyWords.has(term)){score+=2;matched++;}}
      if(!matched||score<2)continue;
      // No images, tool instructions, or credentials are reinterpreted; this is
      // explicitly a historical excerpt, not a live portfolio fact.
      const reply=next?.role==='coach'&&valid(next,now)?safe(next.text,400):undefined;
      hits.push({threadId:thread.id,title:safe(thread.title,80)||'Untitled chat',at:msg.at,user:safe(msg.text),reply,score:score+(thread.id===activeThread?.trim()?0.2:0)});
    }
  }
  return hits.sort((a,b)=>b.score-a.score||b.at-a.at).slice(0,4);
}
export function answerCoachMemory(question:string,threads:readonly CoachThread[],activeThread:string,now:number):string|null{
  if(!historical(question)||continuation(question))return null;
  const id=indonesian(question),hits=retrieveCoachMemory(question,threads,activeThread,now);
  if(!terms(question).size){
    const recent=threads.filter(t=>t.messages.some(m=>valid(m,now))).sort((a,b)=>b.updatedAt-a.updatedAt).slice(0,5);
    if(recent.length)return (id?'Ini beberapa judul percakapan terakhir yang masih tersimpan. Pilih topik yang ingin kamu buka lagi:':'Here are the most recent conversations still in your history. Tell me which topic you want to revisit:')+'\n\n'+recent.map(t=>'- '+(safe(t.title,80)||'Untitled')+' · '+new Intl.DateTimeFormat(id?'id-ID':'en-US',{dateStyle:'medium'}).format(t.updatedAt)).join('\n');
  }
  if(!hits.length)return id?'Aku belum menemukan percakapan sebelumnya yang relevan di riwayat Neko. Sebutkan topik atau nama aset yang kamu ingat.':'I couldn’t find a relevant past conversation in your Neko history. Tell me a topic or asset you remember.';
  const date=(at:number)=>new Intl.DateTimeFormat(id?'id-ID':'en-US',{dateStyle:'medium'}).format(at);
  const heading=id?'Aku menemukan ini dalam riwayat percakapanmu:':'I found this in your previous conversations:';
  const rows=hits.slice(0,3).map(h=>`**${id?'Percakapan':'Chat'}: ${h.title} · ${date(h.at)}**\n\n${id?'Kamu':'You'}: “${h.user}”`+(h.reply?`\n\n${id?'Jawaban Neko saat itu':'Neko’s reply then'}: “${h.reply}”`:''));
  return heading+'\n\n'+rows.join('\n\n')+'\n\n'+(id?'Ini catatan pembahasan lama, bukan konfirmasi saldo atau keputusan saat ini.':'That is a record of the past discussion, not confirmation of your current balance or decision.');
}
export function resolvePreviousCapitalContext(question:string,threads:readonly CoachThread[],activeThread:string,history:readonly Turn[],now:number):{question?:string;history?:readonly Turn[];clarify?:string}|null{
  if(!continuation(question))return null;
  const id=indonesian(question),matches:{text:string;title:string;at:number}[]=[];
  // Prefer a known active-thread plan when the user explicitly asks to resume.
  const local=[...history].reverse().find(m=>m.role==='user'&&capitalDeploymentRequest(m.text)?.amount!=null);
  for(const thread of threads){
    if(thread.id===activeThread)continue;
    const last=[...thread.messages].reverse().find(m=>m.role==='user'&&valid(m,now)&&capitalDeploymentRequest(m.text)?.amount!=null);
    if(last)matches.push({text:last.text,title:safe(thread.title,80),at:last.at});
  }
  const generic=new Set(['continue','resume','revisit','carry','on','deposit','plan','investment','capital','allocation','portfolio','lanjut','lanjutkan','teruskan','modal','rencana','lain','last','recent','next','today','now','rm','myr','rp','idr','usd','sgd','eur','gbp','aud','jpy','ringgit','amount']);
  const specifics=[...terms(question)].filter(w=>!generic.has(w)&&!/^\d+$/.test(w));
  const matching=matches.filter(m=>specifics.some(w=>terms(m.title+' '+m.text).has(w)));
  const considered=specifics.length?matching:matches;
  const chosen=local&&(!specifics.length||specifics.some(w=>terms(local.text).has(w)))?{text:local.text,title:'',at:now}:considered.length===1?considered[0]:undefined;
  if(!chosen)return {clarify:considered.length>1?(id?'Aku menemukan beberapa rencana deposit yang berbeda. Kamu mau lanjut yang mana? Sebutkan nominalnya.':'I found different deposit plans. Which one would you like to continue? Specify the amount.'):(id?'Aku belum menemukan rencana deposit sebelumnya. Sebutkan jumlahnya agar bisa dihitung.':'I couldn’t find a previous deposit plan. Tell me an amount to calculate.')};
  // A previous question is passed to the LOCAL calculator only. Never use old
  // replies/balances as inputs. New explicit amounts override old amounts.
  const amount=question.match(/(?:\b(?:rm|myr|rp|idr|usd|sgd)\s*)?\d+(?:[.,]\d+)*(?:\s*(?:k|ribu|juta|jt|rb|ringgit|myr|idr|rupiah|usd))?/i)?.[0];
  if(amount)return{question:'How about '+amount+'?',history:[{role:'user',text:chosen.text}]};
  return {question:chosen.text,history:[]};
}
