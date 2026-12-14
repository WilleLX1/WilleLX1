import '@fontsource-variable/manrope';
import '@fontsource-variable/space-grotesk';
import '@fontsource/ibm-plex-mono/400.css';
import './dashboard.css';
import { StrictMode, useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Dimension, EventName } from '../../packages/shared/contracts';
import type { Activity, DateRange, Overview, ProjectReport, ProjectRow, Settings, Totals, Traffic } from '../../packages/shared/reports';
import { update, useReport } from './api';

const tabs = [
  ['overview', 'Overview'],
  ['traffic', 'Traffic'],
  ['projects', 'Projects'],
  ['activity', 'Recent activity'],
  ['settings', 'Settings'],
] as const;
type Tab = typeof tabs[number][0];
const names: Record<EventName, string> = { page_view: 'Page views', github_click: 'GitHub clicks', cv_click: 'CV clicks' };
const groups: [Dimension, string][] = [['source', 'Traffic sources'], ['country', 'Countries'], ['device', 'Device categories'], ['os', 'Operating systems'], ['browser', 'Browser families']];
const number = new Intl.NumberFormat('en');
const region = new Intl.DisplayNames('en', { type: 'region' });
const oneDay = 86_400_000;
const today = () => new Date().toISOString().slice(0, 10);
const past = (days: number) => new Date(Date.parse(today()) - (days - 1) * oneDay).toISOString().slice(0, 10);
const currentTab = (): Tab => tabs.find(([key]) => location.hash === `#${key}`)?.[0] ?? 'overview';

function Dashboard() {
  const [tab, setTab] = useState(currentTab);
  const [range, setRange] = useState<DateRange>(() => ({ start: past(7), end: today() }));
  const [draft, setDraft] = useState(range);
  const [rangeError, setRangeError] = useState('');
  const heading = tabs.find(([key]) => key === tab)?.[1];
  const interval = new URLSearchParams({ start: range.start, end: range.end });
  useEffect(() => {
    const sync = () => setTab(currentTab());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  function apply(event: FormEvent) {
    event.preventDefault();
    if (draft.start > draft.end || Date.parse(draft.end) - Date.parse(draft.start) >= 180 * oneDay) {
      setRangeError('Choose a range of up to 180 days.');
      return;
    }
    setRangeError('');
    setRange(draft);
  }

  return <div className="dashboard">
    <a className="skip" href="#main">Skip to content</a>
    <aside className="sidebar">
      <a className="brand" href="#overview"><span className="brand-mark" aria-hidden="true">W</span><span>Wille<span className="accent">LX1</span><small>Portfolio analytics</small></span></a>
      <nav aria-label="Dashboard">
        {tabs.map(([key, label]) => <a key={key} href={`#${key}`} aria-current={tab === key ? 'page' : undefined}>{label}</a>)}
      </nav>
    </aside>
    <main id="main" className="dashboard-main" tabIndex={-1}>
      <div className="dash-heading"><h1>{heading}</h1>{tab !== 'settings' && <span className="utc">UTC</span>}</div>
      {tab !== 'settings' && <form className="range" onSubmit={apply}>
        <label>From <input type="date" value={draft.start} max={today()} required onChange={(event) => setDraft({ ...draft, start: event.target.value })} /></label>
        <label>To <input type="date" value={draft.end} max={today()} required onChange={(event) => setDraft({ ...draft, end: event.target.value })} /></label>
        <button className="primary">Apply dates</button>
        <div className="presets">{[7, 30, 90].map((days) => <button key={days} type="button" onClick={() => {
          const next = { start: past(days), end: today() };
          setRange(next); setDraft(next); setRangeError('');
        }}>{days} days</button>)}</div>
        {rangeError && <p className="error" role="alert">{rangeError}</p>}
      </form>}
      {tab === 'overview' && <OverviewPanel query={interval.toString()} range={range} />}
      {tab === 'traffic' && <TrafficPanel query={interval.toString()} />}
      {tab === 'projects' && <ProjectsPanel query={interval.toString()} key={interval.toString()} />}
      {tab === 'activity' && <ActivityPanel query={interval.toString()} key={interval.toString()} />}
      {tab === 'settings' && <SettingsPanel />}
    </main>
  </div>;
}

function ReportStatus({ error, retry }: { error?: string; retry: () => void }) {
  return error ? <div className="panel error" role="alert">{error} <button type="button" onClick={retry}>Retry</button></div>
    : <p className="panel muted" role="status">Loading report…</p>;
}

function Metrics({ totals }: { totals: Totals }) {
  return <dl className="metrics">{(Object.keys(names) as EventName[]).map((event) =>
    <div className="panel metric" key={event}><dt>{names[event]}</dt><dd>{number.format(totals[event])}</dd></div>)}</dl>;
}

function ProjectTable({ rows }: { rows: ProjectRow[] }) {
  if (!rows.length) return <p className="muted">No project interactions in this range.</p>;
  return <div className="table-scroll"><table>
    <thead><tr><th scope="col">Project</th><th scope="col">Page views</th><th scope="col">GitHub clicks</th><th scope="col">CV clicks</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.page}><th scope="row">{row.title}</th><td>{number.format(row.page_view)}</td><td>{number.format(row.github_click)}</td><td>{number.format(row.cv_click)}</td></tr>)}</tbody>
  </table></div>;
}

function OverviewPanel({ query, range }: { query: string; range: DateRange }) {
  const [selected, setSelected] = useState<'day' | 'hour'>('day');
  const hourlyAllowed = Date.parse(range.end) - Date.parse(range.start) < 7 * oneDay;
  const granularity = hourlyAllowed ? selected : 'day';
  const report = useReport<Overview>(`/api/v1/overview?${query}&granularity=${granularity}`);
  const data = report.data;
  const series = data?.series ?? [];
  const bucketLabel = (label: string) => granularity === 'hour' ? `${label.slice(5, 10)} ${label.slice(11, 16)}` : label.slice(5);
  return <>
    <div className="caption">Page views count visits to individual pages. A visitor can register multiple views.</div>
    <label className="granularity">Chart interval <select value={granularity} onChange={(event) => setSelected(event.target.value === 'hour' ? 'hour' : 'day')}>
      <option value="day">Daily</option><option value="hour" disabled={!hourlyAllowed}>Hourly (up to 7 days)</option>
    </select></label>
    {!data ? <ReportStatus {...report} /> : <>
      <Metrics totals={data.totals} />
      <section className="panel chart-panel">
        <h2>Page views over time</h2>
        {series.some((entry) => entry.count !== null && entry.count > 0) ? <div className="chart">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <AreaChart data={series} margin={{ top: 16, right: 16, left: -12, bottom: 5 }}>
              <CartesianGrid stroke="#313832" vertical={false} />
              <XAxis dataKey="bucket" tickFormatter={bucketLabel} minTickGap={32} tick={{ fill: '#aab4aa', fontSize: 12 }} />
              <YAxis allowDecimals={false} tick={{ fill: '#aab4aa', fontSize: 12 }} />
              <Tooltip labelFormatter={(value) => `${value} UTC`} contentStyle={{ background: '#202620', border: '1px solid #465346', borderRadius: 6 }} />
              <Area name="Page views" dataKey="count" type="monotone" stroke="#d3f779" fill="#d3f779" fillOpacity={0.15} strokeWidth={2} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div> : <p className="empty-chart">No recorded page views in the available portion of this range.</p>}
        {series.some((entry) => entry.count === null) && <p className="muted">Part of this range is outside the configured retention window.</p>}
        {series.length > 0 && <details><summary>View chart data</summary>
          <div className="table-scroll"><table><thead><tr><th scope="col">Bucket (UTC)</th><th scope="col">Page views</th></tr></thead>
          <tbody>{series.map(({ bucket, count }) => <tr key={bucket}><th scope="row">{bucket.replace('T', ' ').replace('Z', '')}</th><td>{count === null ? 'Unavailable' : number.format(count)}</td></tr>)}</tbody></table></div>
        </details>}
      </section>
      <section className="panel"><h2>Popular projects</h2><ProjectTable rows={data.topProjects} /></section>
    </>}
  </>;
}

function categoryName(dimension: Dimension, label: string) {
  if (dimension === 'country' && /^[A-Z]{2}$/.test(label)) return region.of(label) ?? label;
  if (dimension === 'source') return ({ direct: 'Direct / unknown', github: 'GitHub', linkedin: 'LinkedIn', search: 'Search', other: 'Other sites' } as Record<string, string>)[label] ?? label;
  return label;
}

function TrafficPanel({ query }: { query: string }) {
  const report = useReport<Traffic>(`/api/v1/traffic?${query}`);
  if (!report.data) return <ReportStatus {...report} />;
  const values = report.data.dimensions;
  return <><p className="caption">Breakdowns cover page views. Small categories are combined or hidden.</p>
    <div className="traffic-grid">{groups.map(([id, title]) => {
      const categories = values[id] ?? [];
      const maximum = Math.max(1, ...categories.map(({ count }) => count));
      return <section className="panel" key={id}><h2>{title}</h2>
        {categories.length ? <ul className="breakdown">{categories.map(({ category, count }) => <li key={category}>
          <div><span>{categoryName(id, category)}</span><strong>{number.format(count)}</strong></div>
          <span className="bar" aria-hidden="true"><i style={{ width: `${count / maximum * 100}%` }} /></span>
        </li>)}</ul> : <p className="muted">No reportable categories in this range.</p>}
      </section>;
    })}</div>
  </>;
}

function Pager({ page, setPage, hasNext }: { page: number; setPage: (page: number) => void; hasNext: boolean }) {
  if (page === 1 && !hasNext) return null;
  return <nav className="pager" aria-label="Report pages">
    <button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page}</span>
    <button disabled={!hasNext || page >= 99} onClick={() => setPage(page + 1)}>Next</button>
  </nav>;
}

function ProjectsPanel({ query }: { query: string }) {
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<EventName>('page_view');
  const report = useReport<ProjectReport>(`/api/v1/projects?${query}&page=${page}&sort=${sort}`);
  return <><p className="caption">Totals include all pages. The table shows actions taken on individual project pages.</p>
    <label className="granularity">Sort projects <select value={sort} onChange={(event) => { setSort(event.target.value as EventName); setPage(1); }}>
      {(Object.keys(names) as EventName[]).map((event) => <option value={event} key={event}>{names[event]}</option>)}
    </select></label>
    {report.data ? <><Metrics totals={report.data.totals} /><section className="panel"><h2>Project interactions</h2><ProjectTable rows={report.data.rows} /><Pager page={page} setPage={setPage} hasNext={report.data.hasNext} /></section></>
      : <ReportStatus {...report} />}
  </>;
}

function ActivityPanel({ query }: { query: string }) {
  const [page, setPage] = useState(1);
  const report = useReport<Activity>(`/api/v1/activity?${query}&page=${page}`, 30_000);
  const data = report.data;
  return <><p className="caption">Hourly groups of at least three events. Refreshes every 30 seconds while this tab is visible.</p>
    {data ? <section className="panel"><h2>Hourly activity</h2>
      {data.rows.length ? <div className="table-scroll"><table><thead><tr><th scope="col">Hour (UTC)</th><th scope="col">Event</th><th scope="col">Count</th></tr></thead>
        <tbody>{data.rows.map((row) => <tr key={`${row.bucket}:${row.event}`}><th scope="row">{row.bucket.slice(0, 16).replace('T', ' ')}</th><td>{names[row.event]}</td><td>{number.format(row.count)}</td></tr>)}</tbody></table></div>
        : <p className="muted">No reportable activity in this range.</p>}
      <Pager page={page} setPage={setPage} hasNext={data.hasNext} />
    </section> : <ReportStatus {...report} />}
  </>;
}

function SettingsPanel() {
  const report = useReport<Settings>('/api/v1/settings');
  return report.data ? <SettingsForm initial={report.data} /> : <ReportStatus {...report} />;
}

function SettingsForm({ initial }: { initial: Settings }) {
  const [settings, setSettings] = useState(initial);
  const [hourly, setHourly] = useState(String(initial.hourlyDays));
  const [daily, setDaily] = useState(String(initial.dailyDays));
  const [enabled, setEnabled] = useState(initial.collectionEnabled);
  const [confirm, setConfirm] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (Number(daily) < Number(hourly)) {
      setMessage({ text: 'Daily retention must cover at least as many days as hourly retention.', error: true });
      return;
    }
    setPending(true);
    setMessage(undefined);
    try {
      setSettings(await update<Settings>('/api/v1/settings', 'PUT', {
        hourlyDays: Number(hourly), dailyDays: Number(daily), collectionEnabled: enabled,
      }));
      setMessage({ text: 'Settings saved and expired data removed.' });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : 'Settings could not be saved.', error: true });
    } finally { setPending(false); }
  }

  async function erase(event: FormEvent) {
    event.preventDefault();
    if (confirm !== 'DELETE') return;
    setPending(true);
    setMessage(undefined);
    try {
      await update('/api/v1/data', 'DELETE', { confirm });
      setConfirm('');
      setMessage({ text: 'Analytics totals deleted.' });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : 'Data could not be deleted.', error: true });
    } finally { setPending(false); }
  }

  return <>
    <section className="panel">
      <h2>Retention and collection</h2>
      <p className="muted">Shorter retention applies immediately. Collection additionally requires a configured deployment and visitor consent.</p>
      <form className="settings-form" onSubmit={submit}>
        <label>Hourly retention (days)<input type="number" min="1" max="30" required value={hourly} onChange={(event) => setHourly(event.target.value)} /></label>
        <label>Daily retention (days)<input type="number" min="1" max="180" required value={daily} onChange={(event) => setDaily(event.target.value)} /></label>
        <label className="checkbox"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> Accept analytics events</label>
        <button className="primary" disabled={pending}>Save settings</button>
      </form>
    </section>
    <section className="panel">
      <h2>System status</h2>
      <dl className="settings-status">
        <div><dt>Database</dt><dd>Connected</dd></div>
        <div><dt>Collection setting</dt><dd>{settings.collectionEnabled ? 'Accepting' : 'Paused'}</dd></div>
        <div><dt>Last retention cleanup</dt><dd>{settings.lastCleanup ? `${settings.lastCleanup.slice(0, 16).replace('T', ' ')} UTC` : 'No cleanup recorded yet'}</dd></div>
      </dl>
    </section>
    <section className="panel">
      <h2>Delete all analytics</h2>
      <p className="muted">Permanently remove all hourly and daily counts. Type DELETE to confirm.</p>
      <form className="settings-form" onSubmit={erase}>
        <label>Confirmation <input autoComplete="off" value={confirm} onChange={(event) => setConfirm(event.target.value)} /></label>
        <button className="danger" disabled={pending || confirm !== 'DELETE'}>Delete analytics</button>
      </form>
    </section>
    {message && <p className={message.error ? 'error' : 'accent'} role={message.error ? 'alert' : 'status'}>{message.text}</p>}
  </>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><Dashboard /></StrictMode>);
