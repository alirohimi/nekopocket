import { describe, expect, it } from 'vitest';
import { parseCaptureFile, mergeCaptureEvents, dismissCaptureEvent, captureKey } from '../src/domain/expenseCapture';
const tap = { source: 'apple-pay', sourceEventId:'e66f78e5-f3f9-41ec-9e29-e55e5a11a201',
  accountAlias:'Maybank debit', amountMinor:1500, currency:'MYR', capturedAt:'2027-01-01T03:30:00.000Z', merchant:'Synthetic coffee' };
const second = {...tap,sourceEventId:'e66f78e5-f3f9-41ec-9e29-e55e5a11a202'};
const doc = (...events: unknown[])=>JSON.stringify({version:1,events});
describe('Apple Pay local, assisted intake',()=>{
  it('normalizes valid data as pending candidate and preserves the two separate equal-value payments',()=>{
    const events=parseCaptureFile(doc(tap,second));
    expect(events).toHaveLength(2);
    const result=mergeCaptureEvents([],events);
    expect(result.entries.map(e=>e.state)).toEqual(['pending','pending']);
    expect(result.entries.map(e=>e.event.amountMinor)).toEqual([1500,1500]);
  });
  it('rejects a mixed batch atomically, including extra secret or false settlement claims',()=>{
    for (const bad of [{...tap,amountMinor:1.1},{...tap,currency:'XXX'},{...tap,amountMinor:-1},{...tap,capturedAt:'2027-02-30T03:30:00.000Z'},{...tap,merchant:''},{...tap,cardNumber:'1234567890123456'},{...tap,state:'confirmed'},{...tap,accountAlias:'1234567890123456'},{...tap,sourceEventId:'new'}]) {
      expect(()=>parseCaptureFile(doc(second,bad))).toThrow();
    }
  });
  it('rejects oversized input and version mismatch',()=>{
    expect(()=>parseCaptureFile(' '.repeat(262145))).toThrow();
    expect(()=>parseCaptureFile(JSON.stringify({version:2,events:[tap]}))).toThrow();
  });
  it('rejects conflicting same-ID events within a single batch',()=>{
    expect(()=>parseCaptureFile(doc(tap,{...tap,amountMinor:1700}))).toThrow();
  });
  it('replays the same event five times without duplicate items or modifications',()=>{
    const incoming=parseCaptureFile(doc(tap));
    const first=mergeCaptureEvents([],incoming);
    let entries=first.entries;
    for(let i=0;i<5;i++) entries=mergeCaptureEvents(entries,incoming).entries;
    expect(entries).toEqual(first.entries);
    expect(entries).toHaveLength(1);
  });
  it('does not overwrite the original on conflict; marks the candidate for review',()=>{
    const first=mergeCaptureEvents([],parseCaptureFile(doc(tap)));
    const next=mergeCaptureEvents(first.entries,parseCaptureFile(doc({...tap,amountMinor:2000})));
    expect(next.entries).toHaveLength(1);
    expect(next.entries[0].event.amountMinor).toBe(1500);
    expect(next.entries[0].state).toBe('needs-review');
  });
  it('preserves a dismissed identity so reimport cannot restore the same pending event',()=>{
    const first=mergeCaptureEvents([],parseCaptureFile(doc(tap)));
    const dismissed=dismissCaptureEvent(first.entries,captureKey(first.entries[0].event));
    expect(dismissed[0].state).toBe('dismissed');
    expect(mergeCaptureEvents(dismissed,parseCaptureFile(doc(tap))).entries).toEqual(dismissed);
  });
});
