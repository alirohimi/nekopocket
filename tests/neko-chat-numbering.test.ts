import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { Markdown } from '../src/components/Markdown';

const starts = (text: string, continuous = true) =>
  [...renderToStaticMarkup(createElement(Markdown, { text, continueOrderedLists: continuous }))
    .matchAll(/<ol(?: start="(\d+)")?>/g)].map((m) => Number(m[1] ?? 1));

it('continues chat steps across explanations even if the model repeats 1', () => {
  expect(starts('1. Review risk\n\nThink about your goals.\n\n1. Diversify\n1. Review fees\n\nThen check the figures.\n\n1. Make a plan')).toEqual([1, 2, 4]);
});

it('keeps explicit numbers, resets at new headings, and leaves other Markdown alone', () => {
  expect(starts('3. Existing step\n\nExplanation.\n\n7) Later step\n\n## New topic\n\n1. Start again')).toEqual([3, 7, 1]);
  expect(starts('1. First list\n\nSeparate paragraph.\n\n1. New list', false)).toEqual([1, 1]);
});

it('does not count nested bullets as top-level steps', () => {
  expect(starts('1. First\n   - Details\n\nAn explanation.\n\n1. Second')).toEqual([1, 2]);
});
