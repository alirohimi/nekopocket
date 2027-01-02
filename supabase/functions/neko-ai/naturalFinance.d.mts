import type {FinanceTaskFrame} from './contextualAgent.mjs';
export type NaturalEvidence={v:1;frame:FinanceTaskFrame;currency:string;goal:'retirement'|'long-term'|'home'|'education'|null;reserveStatus:'recorded'|'not-recorded'|'unavailable'|'not-requested';estimated:boolean;facts:Record<string,number>};
export function validNaturalEvidence(v:unknown):NaturalEvidence|null;
export function naturalRequestValid(v:unknown):boolean;
export function naturalFinancePrompt(e:NaturalEvidence,retry?:boolean):string;
export function naturalFactKey(k:string):boolean;
export const naturalTasks:Set<string>;
