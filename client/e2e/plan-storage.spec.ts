import { expect, test } from '@playwright/test';
import { dismissSystemNotices } from './helpers';
test('sync a browser leg before export and prevent unsafe reattachment', async ({ page }) => {
  await page.goto('/dashboard');
  await dismissSystemNotices(page);
  await page.locator('.add-trip-card').click();
  const modal = page.locator('.trek-modal-backdrop');
  await modal.getByPlaceholder('e.g. Summer in Japan').fill('Travel check');
  const created = page.waitForResponse((r) => r.url().endsWith('/api/trips') && r.request().method() === 'POST');
  await modal.getByRole('button', { name: 'Create New Trip' }).click();
  const body = await (await created).json();
  const trip = body.trip ?? body;
  const path = '/api/trips/' + trip.id;
  const day = (await (await page.request.get(path + '/days')).json()).days[0];
  for (const name of ['Alpha', 'Beta']) {
    const result = await (
      await page.request.post(path + '/places', { data: { name, lat: 45, lng: name === 'Alpha' ? 2 : 3 } })
    ).json();
    await page.request.post(path + '/days/' + day.id + '/assignments', { data: { place_id: result.place.id } });
  }
  const [a, b] = (await (await page.request.get(path + '/days')).json()).days[0].assignments;
  const key = ['trek-legs-v1', trip.user_id, trip.id, day.id].join(':');
  const leg = {
    id: a.id,
    next: b.id,
    name: 'Alpha',
    destination: 'Beta',
    mode: '巴士',
    minutes: '70',
    configured: true,
    arrival: '14:00',
    departure: '15:30',
    stay: '90',
    note: 'test note',
    url: '',
    links: [{ name: 'schedule', url: 'https://example.com/times' }],
  };
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [key, JSON.stringify([leg])]);
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Export or import a trip' }).click();
  await modal.getByRole('combobox').selectOption(String(trip.id));
  let calls = 0;
  await page.route('**/transfer/export', (r) => {
    calls++;
    return r.fulfill({ status: 503, json: {} });
  });
  const submit = modal.getByRole('button', { name: 'Export', exact: true }).last();
  await submit.click();
  await expect.poll(() => calls, { timeout: 6000 }).toBe(1);
  const stored = (await (await page.request.get(path + '/reservations')).json()).reservations;
  expect(stored).toHaveLength(1);
  expect(stored[0].notes).toContain('https://example.com/times');
  expect(stored[0].notes).toContain('test note');
  expect(stored[0].endpoints).toHaveLength(2);
  await submit.click();
  await expect.poll(() => calls).toBe(2);
  expect((await (await page.request.get(path + '/reservations')).json()).reservations).toHaveLength(1);
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [key, JSON.stringify([{ ...leg, next: 987654 }])]);
  await submit.click();
  await expect(modal.getByText(/Check the connection/)).toBeVisible();
  expect(calls).toBe(2);
});
