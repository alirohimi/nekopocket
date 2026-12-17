import { describe, expect, it } from 'vitest';
import { appTabUrl } from '../src/navigation/portfolioTabs';

const at = (query: string) => new URL('https://omniflow.example/omniflow-web/' + query);

describe('returning to the last Portfolio view', () => {
  it('restores a previously selected tool only on Portfolio navigation', () => {
    const other = appTabUrl(at('?page=investments&section=rebalancer&mode=example'), 'expenses', 'rebalancer');
    expect(other.searchParams.get('section')).toBeNull();
    const back = appTabUrl(other, 'investments', 'rebalancer');
    expect(back.searchParams.get('section')).toBe('rebalancer');
    expect(back.searchParams.get('mode')).toBe('example');
    expect(back.pathname).toBe('/omniflow-web/');
  });

  it('keeps the current deep-linked or editing section on an active-tab tap', () => {
    for (const section of ['breakdown','holding']) {
      const current = at('?page=investments&section=' + section);
      expect(appTabUrl(current, 'investments', 'strategy').href).toBe(current.href);
    }
  });

  it('does not restore editor drafts or unrecognized query values', () => {
    for (const remembered of ['add','holding','nonexistent',undefined]) {
      expect(appTabUrl(at('?page=expenses'), 'investments', remembered).searchParams.has('section')).toBe(false);
    }
  });
});
