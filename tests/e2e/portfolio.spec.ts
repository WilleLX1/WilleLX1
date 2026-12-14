import { expect, test } from '@playwright/test';

test('navigates project details, filters the catalogue, and fits a mobile viewport', async ({ page }) => {
  const cspErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('Content Security Policy')) cspErrors.push(message.text());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/projects by willelx1/i);
  await expect(page.getByRole('heading', { name: /recently updated/i })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('link', { name: 'Browse projects' }).click();
  const repositories = page.locator('[data-repository]');
  const visible = repositories.filter({ visible: true });
  await expect(page.getByRole('link', { name: 'Workbench', exact: true })).toBeVisible();
  expect(await visible.count()).toBeGreaterThan(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('combobox', { name: 'Language' }).selectOption('Dart');
  await expect(visible).toHaveCount(1);
  await expect(visible).toContainText('Clearway');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByRole('searchbox').fill('clearway');
  await expect(visible).toHaveCount(1);
  await page.getByRole('combobox', { name: 'Category' }).selectOption('Security & privacy');
  await expect(page.getByText('No repositories match these filters.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByRole('combobox', { name: 'Sort' }).selectOption('name');
  const names = await visible.evaluateAll((rows) => rows.map((row) => row.getAttribute('data-title') ?? ''));
  expect(names).toEqual([...names].sort(new Intl.Collator('en', { sensitivity: 'base', numeric: true }).compare));
  await page.getByRole('link', { name: 'Blackwire', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Architecture' })).toBeVisible();
  await page.getByText('Repository documentation', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'What is implemented' })).toBeVisible();
  await page.getByRole('link', { name: 'CV', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Technical skills' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(cspErrors).toEqual([]);
});

test('hides the analytics notice after five seconds', async ({ page }) => {
  const start = Date.now();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 1000);
  await page.goto('./');
  const notice = page.getByRole('complementary', { name: 'Visitor statistics' });
  await expect(notice).toBeVisible();
  await page.clock.runFor(4999);
  await expect(notice).toBeVisible();
  await page.clock.runFor(1);
  await expect(notice).toBeHidden();
  await expect(page.getByRole('link', { name: 'Privacy', exact: true })).toBeVisible();
});

test('shows a buttonless notice and honors consent on the privacy page', async ({ page }) => {
  const events: unknown[] = [];
  await page.route('https://collector.example.test/v1/events', async (route) => {
    events.push(JSON.parse(route.request().postData()!));
    await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': 'http://127.0.0.1:4322' } });
  });
  await page.goto('./?secret=unused');
  const notice = page.getByRole('complementary', { name: 'Visitor statistics' });
  await expect(notice).toBeVisible();
  await expect(notice.getByRole('button')).toHaveCount(0);
  expect(events).toHaveLength(0);
  await notice.getByRole('link', { name: 'privacy page' }).click();
  const allow = page.getByRole('button', { name: 'Allow analytics' });
  await expect(allow).toBeVisible();
  expect(events).toHaveLength(0);
  await allow.click();
  await expect.poll(() => events).toEqual([{ event: 'page_view', page: 'privacy', source: 'direct' }]);
  await page.getByRole('link', { name: 'WilleLX1 home' }).click();
  await expect.poll(() => events).toEqual([
    { event: 'page_view', page: 'privacy', source: 'direct' },
    { event: 'page_view', page: 'home', source: 'direct' },
  ]);
  await page.getByRole('link', { name: 'Privacy', exact: true }).click();
  await expect.poll(() => events).toHaveLength(3);
  await page.getByRole('button', { name: 'Decline analytics' }).click();
  await expect(page.getByText('Analytics are off in this browser.')).toBeVisible();
  await page.getByRole('link', { name: 'WilleLX1 home' }).click();
  await expect(notice).toBeHidden();
  expect(events).toHaveLength(3);
});
