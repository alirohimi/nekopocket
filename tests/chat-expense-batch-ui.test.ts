// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { CoachView } from '../src/views/CoachView';

const f = vi.hoisted(() => ({
  provider: vi.fn(), save: vi.fn(), message: vi.fn(),
  image: 'data:image/jpeg;base64,AAAA',
}));
vi.mock('../src/hooks/useLiveData', () => ({ useLiveData: () => ({}) }));
vi.mock('../src/ai/categorize', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/ai/categorize')>(), callLLM: f.provider,
}));
vi.mock('../src/store/store', () => ({
  useVaultStore: () => ({
    vault: { expenses: [], accounts: [], holdings: [], prefs: { baseCurrency: 'MYR' } },
    categories: [{ name: 'Other' }],
    coachMessages: [
      { id: '1', role: 'user', text: '', image: f.image },
      { id: '2', role: 'coach', text: 'Which specific transaction would you like me to log first?' },
    ],
    activeCoachThread: 'synthetic', coachPendingThreads: [], coachThreads: [],
    llmConfig: { provider: 'openai-compat', apiKey: 'dummy', thinking: 'low' },
    entitlements: new Set(['llm-coach']),
    pushCoachMessageTo: f.message, markCoachPending: () => {}, clearCoachPending: () => {}, addExpenses: f.save,
  }),
}));

it('resolves All, shows a multi-row review, and writes only after Save', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  f.provider.mockResolvedValue(JSON.stringify({ rows: [
    { kind: 'expense', merchant: 'Demo Cafe', amount: 7.6, currency: 'MYR', date: '2026-12-18' },
    { kind: 'expense', merchant: 'Demo Bus', amount: 12, currency: 'MYR', date: '2026-12-18' },
    { kind: 'transfer', merchant: 'My own account', amount: 999, currency: 'MYR', date: '2026-12-18' },
  ] }));
  const el = document.body.appendChild(document.createElement('div'));
  const root = createRoot(el);
  try {
    await act(async () => root.render(createElement(CoachView, { initialDraft: 'All', compact: true })));
    await act(async () => el.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!.click());
    expect(f.provider).toHaveBeenCalledOnce();
    expect(f.provider.mock.calls[0][3]).toEqual([f.image]);
    expect(el.querySelectorAll('fieldset')).toHaveLength(2);
    expect(f.save).not.toHaveBeenCalled();
    const save = [...el.querySelectorAll('button')].find(b => b.textContent === 'Save 2 expenses')!;
    await act(async () => save.click());
    expect(f.save).toHaveBeenCalledOnce();
    expect(f.save.mock.calls[0][0].map((x: { merchant: string }) => x.merchant)).toEqual(['Demo Cafe', 'Demo Bus']);
    expect(el.querySelector('fieldset')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    el.remove();
    vi.unstubAllGlobals();
  }
});
