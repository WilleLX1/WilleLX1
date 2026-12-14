import { useEffect, useState } from 'react';

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, credentials: 'same-origin', cache: 'no-store' });
  if ([401, 403].includes(response.status)) throw new Error('Access denied. Sign in again to continue.');
  if (response.status === 204) return undefined as T;
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error('The dashboard session could not be verified. Reload the page to sign in again.');
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.message ?? (response.status === 400 ? 'Check the values and try again.' : 'The analytics service is temporarily unavailable.'));
  return data as T;
}

export function update<T>(path: string, method: 'PUT' | 'DELETE', body: unknown) {
  return api<T>(path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Analytics-Action': 'settings' },
    body: JSON.stringify(body),
  });
}

export function useReport<T>(url: string, interval?: number) {
  const [result, setResult] = useState<{ url: string; data?: T; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let active = false;
    async function load() {
      if (document.visibilityState === 'hidden' || active) return;
      active = true;
      try {
        const data = await api<T>(url, { signal: controller.signal });
        if (!controller.signal.aborted) setResult({ url, data });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ url, error: error instanceof Error ? error.message : 'Analytics unavailable.' });
      } finally {
        active = false;
      }
    }
    void load();
    document.addEventListener('visibilitychange', load);
    const timer = interval ? window.setInterval(load, interval) : undefined;
    return () => {
      controller.abort();
      document.removeEventListener('visibilitychange', load);
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [url, interval, attempt]);
  return { ...(result?.url === url ? result : {}), retry: () => setAttempt((value) => value + 1) };
}
