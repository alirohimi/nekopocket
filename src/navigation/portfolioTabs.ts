const portfolioViews = ['overview', 'accounts', 'market-insights', 'strategy', 'rebalancer', 'breakdown', 'tools', 'fire', 'checkup'] as const;
type RememberablePortfolioSection = (typeof portfolioViews)[number];
export type PageSection = RememberablePortfolioSection | 'add' | 'holding';

export function isRememberablePortfolioSection(section?: string | null): section is RememberablePortfolioSection {
  return typeof section === 'string' && portfolioViews.some(view => view === section);
}

export function isPortfolioSection(section: string | null): section is PageSection {
  return section === 'add' || section === 'holding' || isRememberablePortfolioSection(section);
}

/** Keep the last visited view on tab return without copying a Portfolio-only
 * section into another page's URL or reviving an unfinished editor. */
export function appTabUrl(current: URL, next: string, remembered?: string): URL {
  const url = new URL(current.href);
  const keepCurrent = next === 'investments' && current.searchParams.get('page') === next &&
    isPortfolioSection(current.searchParams.get('section'));
  if (keepCurrent) return url;
  url.searchParams.set('page', next);
  if (next === 'investments' && isRememberablePortfolioSection(remembered)) {
    url.searchParams.set('section', remembered);
  } else {
    url.searchParams.delete('section');
  }
  return url;
}
