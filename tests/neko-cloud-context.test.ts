import { expect,it,vi } from 'vitest';
import type { CoachMessage } from '../src/domain/types';
import { buildShareableCloudHistory } from '../src/ai/coachCloudContext';
import { makeNekoAiClient } from '../src/services/nekoAiClient';
const msg=(id:string,role:'user'|'coach',text:string,ref?:string):CoachMessage=>({id,role,text,at:1,...(ref?{cloudConversationRef:ref}:{})});
it('only includes consecutive previously cloud-approved pairs with the same connection',()=>{
 const rows=[msg('u0','user','private portfolio balance'),msg('a0','coach','secret RM555'),msg('u1','user','what is inflation','ref'),msg('a1','coach','price level growth','ref')];
 expect(buildShareableCloudHistory(rows,'ref','What about rates?')).toEqual([{role:'user',text:'what is inflation'},{role:'assistant',text:'price level growth'}]);
 expect(buildShareableCloudHistory(rows,'other','What about rates?')).toEqual([]);
 expect(buildShareableCloudHistory([...rows,msg('u2','user','my balance','ref'),msg('a2','coach','private balance')],'ref','what about it')).toEqual([]);
 expect(buildShareableCloudHistory([msg('u','user','a'.repeat(4000),'ref'),msg('a','coach','some answer','ref')],'ref','followup')).toEqual([]);
});
it('keeps default wire payload exactly text-only; only explicit opt in adds history',async()=>{
 const fetcher=vi.fn(async (_:RequestInfo|URL,__?:RequestInit)=>Response.json({reply:'ok'}));
 const c=makeNekoAiClient(async()=> 'token',fetcher);
 const h=[{role:'user' as const,text:'Inflation?'},{role:'assistant' as const,text:'General answer'}];
 await c.chat('ref','model','Why?',true);
 expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).not.toHaveProperty('history');
 await c.chat('ref','model','Why?',true,{history:h,confirmed:true});
 expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toMatchObject({policy:'text-only-v1',history:h,historyPolicy:'explicit-cloud-history-v1'});
});

it('semantic routing protocol has no implicit context fields and preserves older explicit consent',async()=>{
 const f=vi.fn(async (_:RequestInfo|URL,__?:RequestInit)=>Response.json({reply:'ok'}));
 const c=makeNekoAiClient(async()=> 'token',f);
 await c.chat('ref','model','Where would you put it?',true,undefined,false,true);
 const body=JSON.parse(String(f.mock.calls[0][1]?.body));
 expect(body).toEqual({ref:'ref',model:'model',text:'Where would you put it?',allowSend:true,policy:'text-only-v1',toolPolicy:'local-vault-v4'});
 const h=[{role:'user' as const,text:'Inflation?'},{role:'assistant' as const,text:'General answer'}];
 await c.chat('ref','model','Why?',true,{history:h,confirmed:true},true,true);
 expect(JSON.parse(String(f.mock.calls[1][1]?.body))).toMatchObject({toolPolicy:'local-vault-v3',history:h,historyPolicy:'explicit-cloud-history-v1'});
});
