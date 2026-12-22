import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, hash = '#/') {
  await page.goto(`/${hash}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

test('uses the expected data source', async ({ page }, info) => {
  await open(page);
  await expect(page.locator('.connection')).toHaveText(
    info.project.name === 'server' ? 'Live from server' : 'Simulated in your browser',
  );
});

test('floor shows every machine and keeps updating @phone', async ({ page }) => {
  await open(page);
  await expect(page.locator('.lane')).toHaveCount(24);
  const speeds = () => page.locator('.lane-speed').allTextContents();
  const before = await speeds();
  await expect.poll(speeds).not.toEqual(before);
});

test('pausing freezes the lanes and resuming catches up', async ({ page }) => {
  await open(page);
  const strip = page.locator('.lane-strip').first();
  const pixels = () => strip.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.waitForTimeout(300);
  const frozen = await pixels();
  await page.waitForTimeout(1500);
  expect(await pixels()).toBe(frozen);
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect.poll(pixels).not.toBe(frozen);
});

test('scrolling the event log to the end loads the oldest rows', async ({ page }) => {
  await open(page, '#/events');
  const grid = page.getByRole('grid');
  await expect(grid.getByText('Job started').first().or(grid.getByRole('gridcell').first())).toBeVisible();
  await grid.focus();
  await page.keyboard.press('Control+End');
  const total = Number(await grid.getAttribute('aria-rowcount'));
  expect(total).toBeGreaterThan(100_000);
  const last = grid.locator(`[aria-rowindex="${total}"]`);
  await expect(last).toBeInViewport();
  await expect(last).not.toHaveAttribute('aria-busy');
  expect(await grid.getByRole('row').count()).toBeLessThan(60);
});

test('the machine page grid only renders the rows in view', async ({ page }) => {
  await open(page, '#/machines/fp-1');
  await expect(page.getByRole('gridcell').first()).not.toBeEmpty();
  expect(await page.getByRole('row').count()).toBeLessThan(60);
});

test('filters live in the link', async ({ page }) => {
  await open(page, '#/events');
  await page.getByRole('combobox', { name: 'Machines' }).fill('gluer');
  await page.keyboard.press('Enter');
  await page.getByLabel('Fault', { exact: true }).check();
  await page.getByRole('searchbox').fill('jam');
  await expect(page).toHaveURL(/machine=fg-1&severity=fault&q=jam/);
  const rows = page.getByRole('grid').locator('.grid-body [role=row]');
  await expect(rows.first()).toContainText('Sheet jam at infeed');
  const summary = await page.locator('.grid-summary p').textContent();
  await page.reload();
  await expect(page.locator('.grid-summary p')).toHaveText(summary!);
  await expect(page.getByRole('button', { name: 'Remove FG-1' })).toBeVisible();
});

test('an empty result offers a way out', async ({ page }) => {
  await open(page, '#/events?q=nothing-has-this-text');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).toHaveURL(/#\/events$/);
  await expect(page.getByRole('searchbox')).toHaveValue('');
});

test('dragging across a chart zooms every chart and the link', async ({ page }) => {
  await open(page, '#/machines/fp-1');
  const box = (await page.locator('.chart-plot').first().boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.4, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + 60, { steps: 5 });
  await page.mouse.up();
  await expect(page).toHaveURL(/from=\d+&to=\d+/);
  await page.getByRole('button', { name: 'Back to live' }).click();
  await expect(page).not.toHaveURL(/from=/);
});

test('charts can be read and zoomed with the keyboard', async ({ page }) => {
  await open(page, '#/machines/fp-1');
  const chart = page.getByRole('slider', { name: 'Speed over time' });
  await chart.focus();
  await page.keyboard.press('Home');
  const first = await chart.getAttribute('aria-valuetext');
  expect(first).toMatch(/^\d\d:\d\d:\d\d, [\d,]+ sheets\/h$/);
  await page.keyboard.press('ArrowRight');
  await expect(chart).not.toHaveAttribute('aria-valuetext', first!);
  await page.keyboard.press('+');
  await expect(page.getByText(/^Showing/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText(/^Showing/)).toBeHidden();
});

test('dialog returns focus to where it came from', async ({ page }) => {
  await open(page, '#/events');
  const grid = page.getByRole('grid');
  await expect(grid.getByRole('gridcell').first()).not.toBeEmpty();
  await grid.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(grid).toBeFocused();
});

for (const theme of ['light', 'dark'] as const) {
  for (const [name, hash] of [['floor', '#/'], ['machine', '#/machines/fp-1'], ['events', '#/events?machine=fp-1']] as const) {
    test(`${name} page has no accessibility violations in ${theme} theme @phone`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await open(page, hash);
      if (hash !== '#/') await expect(page.getByRole('gridcell').first()).not.toBeEmpty();
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
    });
  }
}
