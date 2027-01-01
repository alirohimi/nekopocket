import {it,expect,vi} from 'vitest';
import {makeNekoAiClient} from '../src/services/nekoAiClient';
it('sends only current typed message and valid public evidence; rejects private fields before network transmission',async()=>{
 const fetcher=vi.fn(async()=>Response.json({reply:'fixture'}));
 const client=makeNekoAiClient(async()=> 'fixture-token',fetcher);
 const q='How do I enter each previous order?';
 await client.agentPlan('ref','model',q);
 await client.agentExplain('ref','model',q,{purpose:'order_instructions',hasOrder:true,quotes:[]});
 const bodies=fetcher.mock.calls.map(([,init]:any)=>JSON.parse(init.body));
 expect(bodies[0]).toEqual({ref:'ref',model:'model',text:q,allowSend:true,policy:'text-only-v1',toolPolicy:'hybrid-agent-v1'});
 expect(bodies[1]).toEqual({ref:'ref',model:'model',text:q,allowSend:true,policy:'text-only-v1',agentEvidence:{purpose:'order_instructions',hasOrder:true,quotes:[]}});
 await expect(client.agentExplain('ref','model',q,{purpose:'order_instructions',hasOrder:true,quotes:[],budget:1900} as any)).rejects.toThrow();
 expect(fetcher).toHaveBeenCalledTimes(2);
});
