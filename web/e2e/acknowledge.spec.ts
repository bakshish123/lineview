import { expect, test } from '@playwright/test';

const FAULT = {
  id: 900_001, t: Date.now(), machineId: 'fp-1', severity: 'fault', code: 'JAM-01', message: 'Sheet jam at infeed', ack: null,
};

/** Real faults are random, so these two put one on screen by editing the server's bootstrap. */
test.describe('acknowledging a fault', () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== 'server', 'needs HTTP to intercept');
    await page.route('**/api/bootstrap', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), openFaults: [FAULT] } });
    });
    await page.route('**/api/stream*', (route) => route.abort());
    await page.goto('/');
    await page.getByRole('button', { name: 'Acknowledge FP-1: Sheet jam at infeed' }).click();
    await page.getByLabel('Your name').fill('Ana');
  });

  test('removes it and confirms', async ({ page }) => {
    await page.route('**/ack', (route) =>
      route.fulfill({ json: { ...FAULT, ack: { by: 'Ana', note: '', t: Date.now() } } }),
    );
    await page.getByRole('button', { name: 'Acknowledge', exact: true }).click();
    await expect(page.getByText('FP-1 acknowledged')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Unacknowledged faults' })).toBeHidden();
  });

  test('puts it back and says why when someone else was first', async ({ page }) => {
    await page.route('**/ack', (route) =>
      route.fulfill({ status: 409, json: { error: 'Someone else already acknowledged it' } }),
    );
    await page.getByRole('button', { name: 'Acknowledge', exact: true }).click();
    await expect(page.getByText('FP-1 was not acknowledged. Someone else already acknowledged it.')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Acknowledge FP-1/ })).toBeVisible();
  });
});
