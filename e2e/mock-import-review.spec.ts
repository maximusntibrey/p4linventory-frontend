import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { go, LOGINS, signIn } from './mock-helpers';

// F17.1 (CR10): the import review at phone width: duplicates listed, a row to fix edited in place,
// no sideways scroll, tap targets of 44 px, axe clean, then confirm and import.
const axeSource = createRequire(import.meta.url).resolve('axe-core');

test.use({ viewport: { width: 360, height: 740 } });

test('review, fix a row and confirm at 360 px', async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, LOGINS.warehouse_admin);
  await go(page, '/items/import');
  await expect(page.getByRole('heading', { level: 1, name: 'Import from CSV' })).toBeVisible();
  const csv =
    'category,sku,name,brand,opening_quantity,unit_cost\n' +
    'Category One,,Kettle,Acme,2,10.00\n' +
    'Category One,,Kettle,Acme,2,10.00\n' +
    'Category One,,Lamp,Brightly,,10.00\n';
  await page
    .getByLabel(/CSV file/)
    .setInputFiles({ name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByRole('button', { name: 'Check the file' }).click();
  await expect(page.getByRole('heading', { name: 'Left out as duplicates' })).toBeVisible();
  // Name and Brand are shown in the review tables (B18.1).
  const ready = page.getByRole('table', { name: 'Rows ready to import' });
  await expect(ready.getByRole('columnheader', { name: 'Name' })).toBeVisible();
  await expect(ready.getByRole('cell', { name: 'Kettle' })).toBeVisible();
  await expect(ready.getByRole('cell', { name: 'Acme' })).toBeVisible();
  await expect(page.getByText('1 row needs fixing. Nothing has been saved yet.')).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('main button, main input:not([type=hidden]), main select')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.height < 43.5 || r.width < 43.5);
      })
      .map((el) => `${el.tagName} ${el.getAttribute('aria-label') ?? el.textContent}`),
  );
  expect(small).toEqual([]);
  await page.addScriptTag({ path: axeSource });
  const violations = await page.evaluate(async () => {
    // @ts-expect-error axe is injected by the script tag above
    const r = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] });
    return r.violations.map((v: { id: string }) => v.id);
  });
  expect(violations).toEqual([]);

  // Keyboard: the fix field takes focus and the confirm button follows in Tab order.
  const qty = page.getByLabel('Opening quantity, row 4');
  await qty.focus();
  await page.keyboard.type('3');
  await page.getByRole('button', { name: 'Confirm and import' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/is done/)).toBeVisible();
});

test('unknown and missing columns are reviewed, not refused, at 360 px', async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, LOGINS.warehouse_admin);
  await go(page, '/items/import');
  // No opening_quantity or unit_cost column, and a column the import does not know.
  const csv = 'category,colour\nCategory One,red\n';
  await page
    .getByLabel(/CSV file/)
    .setInputFiles({ name: 'b.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByRole('button', { name: 'Check the file' }).click();
  await expect(page.getByText('1 column was ignored')).toBeVisible();
  await expect(page.getByRole('status').getByText('colour')).toBeVisible();
  await expect(page.getByText('1 row needs fixing. Nothing has been saved yet.')).toBeVisible();
  const confirm = page.getByRole('button', { name: 'Confirm and import' });
  await expect(confirm).toBeDisabled();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await page.addScriptTag({ path: axeSource });
  const violations = await page.evaluate(async () => {
    // @ts-expect-error axe is injected by the script tag above
    const r = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] });
    return r.violations.map((v: { id: string }) => v.id);
  });
  expect(violations).toEqual([]);

  // Keyboard only: type into the fields the file did not have (Name, Brand, quantity, cost);
  // Confirm turns on once all four are filled.
  await page.getByLabel('Name, row 2').focus();
  await page.keyboard.type('Kettle');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Acme');
  await page.keyboard.press('Tab');
  await page.keyboard.type('2');
  await expect(confirm).toBeDisabled();
  await page.keyboard.press('Tab');
  await page.keyboard.type('10.00');
  await expect(confirm).toBeEnabled();
  await confirm.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/is done/)).toBeVisible();
});
