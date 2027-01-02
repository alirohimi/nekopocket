import {describe,it,expect} from 'vitest';
import {parseBrokerOcrText} from '../src/ai/brokerSync';
const accounts=[{id:'a',platformName:'StashAway Monthly Portfolio'},{id:'b',platformName:'HATA'},{id:'c',platformName:'StashAway Simple'}];
const parse=(text:string)=> parseBrokerOcrText(text,accounts);
describe('private broker screenshot scan for ordinary users',()=>{
 it('extracts distinct explicitly denominated account rows, excluding total and signed P&L',()=>{
  expect(parse('Total RM 18,000.00\nMonthly Portfolio RM 10,000.00\n-RM 400.00\nHATA\nBalance MYR 2,000.25\nStashAway Simple RM 6,000.00')).toEqual([
   expect.objectContaining({matchedAccountId:'a',currentValueBase:10000,currency:'MYR',pnlBase:null}),
   expect.objectContaining({matchedAccountId:'b',currentValueBase:2000.25,currency:'MYR',pnlBase:null}),
   expect.objectContaining({matchedAccountId:'c',currentValueBase:6000,currency:'MYR',pnlBase:null})
  ]);
 });
 it('does not infer currency, mix two values, accept malformed grouping, or guess an unlabeled account',()=>{
  expect(parse('HATA 2,000.00\nMonthly Portfolio RM 10,000.00 RM 400.00\nStashAway Simple RM 6,00.00\nTotal RM 11,000.00')).toEqual([]);
 });
 it('requires review for duplicate readings and accepts explicit foreign currency',()=>{
  const rows=parse('HATA USD 100.00\nHATA USD 120.00');
  expect(rows).toHaveLength(2);
  expect(rows.every(row=>row.matchedAccountId===null&&row.currency==='USD')).toBe(true);
 });
});
