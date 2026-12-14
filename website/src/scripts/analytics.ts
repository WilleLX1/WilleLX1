import { referrerSource } from '../../../packages/shared/telemetry';

const noticeDurationMs = 5_000;
const endpoint = document.body.dataset.analytics;
const page = document.body.dataset.page;
if (endpoint && page && page !== 'not-found') installAnalytics(endpoint, page);

function installAnalytics(endpoint: string, page: string) {
  const key = 'willelx1.analytics.v1';
  const lifetime = 180 * 24 * 60 * 60 * 1000;
  const notice = document.querySelector<HTMLElement>('[data-analytics-notice]');
  const controls = document.querySelector<HTMLElement>('[data-privacy-buttons]');
  const status = document.querySelector('[data-choice-status]');
  let choice: 'on' | 'off' | null = null;
  let noticeUntil: number | undefined;
  let counted = false;

  function readChoice() {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (saved && saved.until > Date.now() && (saved.value === 'on' || saved.value === 'off')) return saved.value as 'on' | 'off';
    } catch { /* The preference still works for the current page. */ }
    return null;
  }

  function send(event: 'page_view' | 'github_click' | 'cv_click') {
    if (choice !== 'on') return;
    const body = event === 'page_view'
      ? { event, page, source: referrerSource(document.referrer, location.origin) }
      : { event, page };
    void fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(body),
      keepalive: true,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    }).catch(() => undefined);
  }

  function render() {
    if (notice) {
      if (noticeUntil === undefined && choice === null && !controls && document.visibilityState === 'visible') {
        noticeUntil = Date.now() + noticeDurationMs;
        window.setTimeout(render, noticeDurationMs);
      }
      notice.hidden = choice !== null || noticeUntil === undefined || Date.now() >= noticeUntil;
    }
    if (controls) controls.hidden = false;
    if (status) status.textContent = choice === 'on' ? 'Analytics are allowed in this browser.' : 'Analytics are off in this browser.';
    if (choice === 'on' && !counted && document.visibilityState === 'visible') {
      counted = true;
      send('page_view');
    }
  }

  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-choice]')) {
    button.addEventListener('click', () => {
      choice = button.dataset.choice === 'on' ? 'on' : 'off';
      try {
        localStorage.setItem(key, JSON.stringify({ value: choice, until: Date.now() + lifetime }));
      } catch { /* Local storage may be blocked. */ }
      render();
    });
  }
  const handleClick = (event: MouseEvent) => {
    if (event.defaultPrevented || (event.type === 'auxclick' && event.button !== 1) || !(event.target instanceof Element)) return;
    const name = event.target.closest('a[data-event]')?.getAttribute('data-event');
    if (name === 'github_click' || name === 'cv_click') send(name);
  };
  document.addEventListener('click', handleClick);
  document.addEventListener('auxclick', handleClick);
  document.addEventListener('visibilitychange', render);
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) choice = readChoice();
    render();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === key || event.key === null) {
      choice = readChoice();
      render();
    }
  });
  choice = readChoice();
  render();
}
