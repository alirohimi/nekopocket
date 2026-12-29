// Validate the optional explicitly reviewed conversation history independently
// of the existing text-only policy. Default clients send none.
export function validatedCloudHistory(body){
 const has=Object.hasOwn(body,'history'),policy=Object.hasOwn(body,'historyPolicy');
 if(!has&&!policy)return [];
 if(!has||body.historyPolicy!=='explicit-cloud-history-v1'||!Array.isArray(body.history)||body.history.length<2||body.history.length>6||body.history.length%2!==0)return null;
 const history=body.history;
 if(history.some((row,i)=>!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==2||row.role!==(i%2?'assistant':'user')||typeof row.text!=='string'||!row.text.trim()))return null;
 if(new TextEncoder().encode(JSON.stringify(history)).length>2200)return null;
 return history.map(({role,text})=>({role,text}));
}
