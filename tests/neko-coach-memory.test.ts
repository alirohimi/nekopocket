import { describe,it,expect } from 'vitest';
import type { CoachThread } from '../src/domain/types';
import { answerCoachMemory, retrieveCoachMemory, resolvePreviousCapitalContext } from '../src/ai/coachMemory';
const now=Date.UTC(2026,11,29);
const thread=(id:string,title:string,text:string,at:number,reply='Example response'):CoachThread=>({id,title,createdAt:at,updatedAt:at,messages:[{id:id+'u',role:'user',text,at},{id:id+'a',role:'coach',text:reply,at:at+1}]});
const threads=[thread('old','Portfolio plan','I want to deposit 4000 ringgit how to distribute?',now-1000,'Historical allocation plan'),thread('rent','Housing','My rent is 1800 ringgit',now-10000),thread('new','New chat','',now-2)];
describe('private cross-thread context',()=>{
 it('retrieves relevant old turns and attributes conversation/date, never invents current data',()=>{
   const found=retrieveCoachMemory('What did we discuss about portfolio deposit?',threads,'new',now);
   expect(found[0].threadId).toBe('old');
   const reply=answerCoachMemory('What did we discuss about portfolio deposit?',threads,'new',now)!;
   expect(reply).toContain('Portfolio plan');expect(reply).toContain('4000 ringgit');expect(reply).toContain('Historical allocation plan');expect(reply).not.toContain('1800');expect(reply).toMatch(/previous|past|history/i);
 });
 it('does not return unrelated or removed chats',()=>{
   expect(answerCoachMemory('Do you remember my wedding?',threads,'new',now)).toMatch(/couldn.t find|not found/i);
   expect(answerCoachMemory('Do you remember my deposit?',threads.filter(t=>t.id!=='old'),'new',now)).not.toContain('4000');
   expect(answerCoachMemory('What is inflation?',threads,'new',now)).toBeNull();
 });
 it('resolves explicit cross-chat continuation, but not ambiguous unqualified amounts',()=>{
   const result=resolvePreviousCapitalContext('Continue my previous deposit plan',threads,'new',[],now);
   expect(result?.question).toContain('4000');
   expect(resolvePreviousCapitalContext('5000',threads,'new',[],now)).toBeNull();
   const newer=thread('other','Different deposit','I want to invest RM 6000 how should I distribute?',now-500);
   expect(resolvePreviousCapitalContext('Continue my previous deposit plan',[...threads,newer],'new',[],now)?.clarify).toMatch(/which|different/i);
 });
 it('retrieves explicit Indonesian memory request without sharing other conversation',()=>{
   const reply=answerCoachMemory('Ingat pembahasan deposit sebelumnya?',threads,'new',now)!;
   expect(reply).toContain('4000 ringgit');expect(reply).toContain('Percakapan');
 });
});

it('finds a relevant topic mentioned in the historical answer and makes generic recall useful',()=>{
 const onlyReply=thread('x','A conversation','What should I do next?',now-20,'We discussed inflation-adjusted retirement projection.');
 expect(answerCoachMemory('Do you remember our retirement projection?', [...threads,onlyReply], 'new', now)).toContain('inflation-adjusted retirement');
 const generic=answerCoachMemory('What did we discuss before?',threads,'new',now)!;
 expect(generic).toContain('Portfolio plan');
 expect(generic).not.toContain('1800 ringgit');
});

it('chooses a specifically named previous plan over ambiguous unrelated plans',()=>{
 const btc=thread('btc','Bitcoin deposit plan','I want to deposit RM 4000 into BTC, how to distribute?',now-1000);
 const gold=thread('gold','Gold deposit plan','I want to deposit RM 5000 into gold, how to distribute?',now-500);
 expect(resolvePreviousCapitalContext('Continue my previous Bitcoin deposit plan',[btc,gold],'new',[],now)?.question).toContain('4000');
});
