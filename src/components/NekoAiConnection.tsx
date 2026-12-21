import { useEffect, useState } from 'react'
import './NekoAiConnection.css'
import { nekoAiClient, providerLabel, type NekoConnection, type NekoProvider } from '../services/nekoAiClient'

export function NekoAiConnection() {
  const [connection, setConnection]=useState<NekoConnection|null>(null)
  const [provider,setProvider]=useState<NekoProvider>('openai')
  const [key,setKey]=useState('')
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  useEffect(()=>{
    let alive=true
    nekoAiClient.connection().then(c=>{if(alive)setConnection(c)}).catch(()=>{if(alive)setMessage('AI settings are unavailable.')})
    return ()=>{alive=false}
  },[])
  const run=async(job:()=>Promise<void>)=>{
    setBusy(true);setMessage('')
    try{await job()}catch(e){setMessage(e instanceof Error?e.message:'AI connection failed.')}
    finally{setBusy(false)}
  }
  return <section className="card neko-ai-card" aria-label="AI connection">
    <h2>AI connection</h2>
    <p>{connection?.source==='default' ? 'Using NekoPocket AI' : connection?.provider ? 'Your connection: '+providerLabel[connection.provider] : 'No active cloud AI connection.'}</p>
    <p className="small muted">Connect an API key for your NekoPocket account only. A ChatGPT or Claude subscription isn’t an API key. Choose your model in chat.</p>
    <form className="neko-ai-form" onSubmit={e=>{e.preventDefault();const secret=key.trim();setKey('');if(secret)void run(async()=>{
      setConnection(await nekoAiClient.connect(provider,secret));setMessage('Connection saved. Use Test connection to check your key.')
    })}}>
      <div className="neko-ai-fields">
      <label><span>Provider</span><select value={provider} onChange={e=>setProvider(e.target.value as NekoProvider)}>
        {Object.entries(providerLabel).map(([id,label])=><option key={id} value={id}>{label}</option>)}
      </select></label>
      <label><span>API key</span><input type="password" value={key} onChange={e=>setKey(e.target.value)} autoComplete="off" spellCheck={false} required /></label>
      </div>
      <div className="neko-ai-actions">
      <button type="submit" className="btn" disabled={busy||!key.trim()}>Connect</button>
      <button type="button" className="btn ghost" disabled={busy||!connection?.ref} onClick={()=>{const ref=connection?.ref;if(ref)void run(async()=>{
        const {modelCount}=await nekoAiClient.test(ref)
        setMessage(modelCount>0?(connection?.source==='default'?'NekoPocket AI connection verified.':'Connection verified. '+modelCount+' chat models available.'):'Connected, but no supported chat models were found.')
      })}}>Test connection</button>
      {connection?.source==='personal' && <button type="button" className="btn ghost neko-ai-disconnect" disabled={busy} onClick={()=>void run(async()=>{
        setConnection(await nekoAiClient.disconnect());setMessage('Personal connection disconnected.')
      })}>Disconnect and use default</button>}
      </div>
    </form>
    <p role="status" className="small muted neko-ai-status">{message}</p>
  </section>
}
