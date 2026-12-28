export type PlatformRoute={provider:'openai'|'claude'|'gemini'|'openai-compat';baseUrl:string|null}
export const legacyCompatBase:string
export function canonicalCompatBase(value:unknown):string|null
export function normalizePlatformRoute(provider:unknown,baseUrl:unknown):PlatformRoute|null
export function sameCredentialRoute(left:PlatformRoute|null,right:PlatformRoute|null):boolean
export function compatibleModel(value:unknown):boolean
