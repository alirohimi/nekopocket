import type { CoachMessage } from '../domain/types';
export type CloudTurn = {role:'user'|'assistant';text:string};
// Cloud history is deliberately opt-in. A local tool answer, image, older
// unmarked turn, or different provider ends the eligible suffix.
export function buildShareableCloudHistory(messages:readonly CoachMessage[],ref:string,question:string):CloudTurn[]{
 if(!ref||!question.trim())return [];
 const pairs:CloudTurn[][]=[];
 let total=0;
 for(let i=messages.length-1;i>0&&pairs.length<3;i-=2){
   const a=messages[i],u=messages[i-1];
   if(a.role!=='coach'||u.role!=='user'||a.cloudConversationRef!==ref||u.cloudConversationRef!==ref||a.image||u.image||!u.text.trim()||!a.text.trim())break;
   // Reading IDs are local UI data, not a model reply.
   const pair:CloudTurn[]=[{role:'user',text:u.text},{role:'assistant',text:a.text.replace(/\n\n\[\[NEKO_READING:[^\]\r\n]*\]\]\s*$/,'')}];
   const bytes=new TextEncoder().encode(JSON.stringify(pair)).length;
   if(total+bytes>2000||new TextEncoder().encode(JSON.stringify(question)).length+total+bytes>7000)break;
   pairs.unshift(pair);total+=bytes;
 }
 return pairs.flat();
}
