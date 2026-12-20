import { describe, expect, it } from 'vitest';
import { coachReading, readingPrompt, spendCategoryHelp, withCoachReading, splitCoachReading } from '../src/ai/coachKnowledge';

describe('verified Neko reading and plain-language categorization', () => {
  it('understands the screenshot request without pretending to have measured spending', () => {
    const reply = spendCategoryHelp('i want to have better spend cateogrize');
    expect(reply).toContain('Start with **Other**');
    expect(reply).toContain('No categories were changed.');
    expect(reply).not.toMatch(/\d+%/);
    expect(spendCategoryHelp('tolong kasih tips kategori pengeluaran')).toContain('Mulai dari');
    expect(spendCategoryHelp('Edit my Grab category to transport')).toBeNull();
    expect(spendCategoryHelp('How much did I spend by category?')).toBeNull();
  });

  it('selects only relevant financial sources and separates industry sources from regulators', () => {
    expect(coachReading('What does Bogle say about index funds?').map(s => s.id))
      .toEqual(['bogle', 'buffett']);
    expect(coachReading('How risky is Bitcoin?').map(s => s.id))
      .toEqual(['sec-crypto', 'binance']);
    expect(readingPrompt('What is margin of safety?')).toContain('The Intelligent Investor');
    expect(coachReading('What is my balance at Maybank?')).toEqual([]);
  });

  it('renders only preapproved reading links selected for the question', () => {
    const text = withCoachReading('Short answer.\n\n[[NEKO_READING:binance,not-real]]', 'What does Charlie Munger teach?');
    const read = splitCoachReading(text);
    expect(read.text).toBe('Short answer.');
    expect(read.sources.map(s => s.id)).toEqual(['munger']);
    expect(read.sources[0].url).toMatch(/^https:\/\/stripe\.press\//);
    expect(splitCoachReading('text\n\n[[NEKO_READING:bogus]]').sources).toEqual([]);
  });
});
