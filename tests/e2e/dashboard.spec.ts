import { expect, test } from '@playwright/test';

const collector = 'http://127.0.0.1:8797';
const admin = 'http://127.0.0.1:8798';

test('records synthetic events in local D1 and presents them in the private dashboard', async ({ page, request }) => {
  const today = new Date().toISOString().slice(0, 10);
  const headers = { Origin: 'http://127.0.0.1:4321' };
  for (let index = 0; index < 3; index++) {
    const result = await request.post(`${collector}/v1/events`, {
      data: { event: 'page_view', page: 'projects/blackwire', source: 'github' },
      headers,
    });
    expect(result.status()).toBe(204);
  }
  expect((await request.get(`${collector}/api/v1/traffic`, { headers })).status()).toBe(404);
  expect((await request.get(`${admin}/api/v1/overview?start=${today}&start=${today}`)).status()).toBe(400);
  await page.goto(admin);
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Blackwire 3 0 0/ })).toBeVisible();
  await page.getByRole('link', { name: 'Traffic' }).click();
  await expect(page.getByRole('heading', { name: 'Traffic sources' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'GitHub' })).toHaveText('GitHub3');
  await page.getByRole('link', { name: 'Recent activity' }).click();
  await expect(page.getByRole('row', { name: /Page views 3/ })).toBeVisible();
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByText('Connected')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete analytics' })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Confirmation' }).fill('DELETE');
  await page.getByRole('button', { name: 'Delete analytics' }).click();
  await expect(page.getByText('Analytics totals deleted.')).toBeVisible();
  const response = await request.get(`${admin}/api/v1/overview`);
  expect((await response.json()).totals.page_view).toBe(0);
});
