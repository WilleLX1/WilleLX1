import type { Dimension } from '../../../packages/shared/contracts';

export function trafficCategories(agent: string, country: unknown): Omit<Record<Dimension, string>, 'source'> {
  const ua = agent.slice(0, 512);
  const device = !ua || /bot|crawler|spider/i.test(ua) ? 'Unknown'
    : /iPad|Tablet|Kindle|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) ? 'Tablet'
    : /Mobile|iPhone|iPod/i.test(ua) ? 'Mobile' : 'Desktop';
  const os = /iPhone|iPad|iPod/i.test(ua) ? 'iOS'
    : /Android/i.test(ua) ? 'Android'
    : /Windows/i.test(ua) ? 'Windows'
    : /CrOS/i.test(ua) ? 'ChromeOS'
    : /Macintosh|Mac OS/i.test(ua) ? 'macOS'
    : /Linux/i.test(ua) ? 'Linux' : 'Unknown';
  const browser = /Edg(?:e|A|iOS)?\//i.test(ua) ? 'Edge'
    : /OPR\/|Opera/i.test(ua) ? 'Opera'
    : /Firefox\/|FxiOS\//i.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS\//i.test(ua) ? 'Chrome'
    : /Safari\//i.test(ua) ? 'Safari' : 'Unknown';
  return {
    country: typeof country === 'string' && /^[A-Z]{2}$/.test(country) && country !== 'XX' ? country : 'Unknown',
    device, os, browser,
  };
}
