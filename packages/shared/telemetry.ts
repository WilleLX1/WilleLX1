export const sources = ['direct', 'github', 'linkedin', 'search', 'other'] as const;
export type Source = typeof sources[number];

export function referrerSource(referrer: string, origin: string): Source {
  if (!referrer) return 'direct';
  try {
    const url = new URL(referrer);
    if (url.origin === origin) return 'direct';
    const host = url.hostname.toLowerCase();
    const matches = (base: string) => host === base || host.endsWith(`.${base}`);
    if (matches('github.com')) return 'github';
    if (matches('linkedin.com') || matches('lnkd.in')) return 'linkedin';
    if (['bing.com', 'duckduckgo.com', 'search.yahoo.com', 'ecosia.org', 'brave.com', 'startpage.com'].some(matches)
      || /(^|\.)google\.(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(host)) return 'search';
    return 'other';
  } catch {
    return 'direct';
  }
}
