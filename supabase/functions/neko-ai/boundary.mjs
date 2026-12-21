const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const encoder=new TextEncoder(), decoder=new TextDecoder()
const encode=(bytes)=>btoa(String.fromCharCode(...bytes))
const decode=(value)=>Uint8Array.from(atob(value),c=>c.charCodeAt(0))
const boundTo=(subject)=> {
  if (!uuid.test(subject)) throw new Error('Invalid account')
  return encoder.encode('nekopocket-ai-connection:v1:'+subject.toLowerCase())
}

export async function verifySubject(token, config, fetcher=fetch) {
  if (typeof token!=='string'||!/^[A-Za-z0-9_.-]{1,8192}$/.test(token)) return null
  const r=await fetcher(new URL('/auth/v1/user',config.url).href,{
    headers:{apikey:config.publishableKey,Authorization:'Bearer '+token},
    redirect:'error', signal:AbortSignal.timeout(4000)
  })
  if (!r.ok) return null
  const identity=await r.json()
  return typeof identity.id==='string' && uuid.test(identity.id) && identity.is_anonymous===false
      && typeof identity.email_confirmed_at==='string' && identity.email_confirmed_at.length
    ? identity.id.toLowerCase() : null
}

export function makeConnectionStore(keyBytes, rows) {
  if (keyBytes.byteLength!==32) throw new Error('Invalid storage key')
  const key=crypto.subtle.importKey('raw',keyBytes,'AES-GCM',false,['encrypt','decrypt'])
  return Object.freeze({
    async get(subject) {
      const associatedData=boundTo(subject)
      const row=await rows.get(subject)
      if (!row) return null
      if (row.version!==1) throw new Error('Unsupported credential version')
      const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(row.nonce),additionalData:associatedData},await key,decode(row.ciphertext))
      return JSON.parse(decoder.decode(bytes))
    },
    async put(subject, connection) {
      const associatedData=boundTo(subject)
      const iv=crypto.getRandomValues(new Uint8Array(12))
      const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:associatedData},await key,encoder.encode(JSON.stringify(connection)))
      await rows.put(subject,{version:1,nonce:encode(iv),ciphertext:encode(new Uint8Array(encrypted))})
    },
    async remove(subject) {
      boundTo(subject)
      await rows.remove(subject)
    }
  })
}
