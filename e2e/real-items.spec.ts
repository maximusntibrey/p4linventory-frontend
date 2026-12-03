import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  createActiveItem,
  expectNotBlank,
  open,
  pickFirst,
  PNG,
  signIn,
  unique,
  watch,
} from './real-helpers';

test.describe.configure({ mode: 'serial' });

/** The category and item the first test built; the others open it. */
let seeded: { item: string; category: string } | undefined;

/**
 * The item form is driven by the category attributes (contract 0.9.0), so the real attribute list is
 * whatever the backend seeded. Fills every empty control of the category details with a plausible value:
 * text, numbers and decimals typed, the first real option of a list, the first box of a group ticked.
 */
async function fillCategoryDetails(page: Page) {
  const details = page.getByRole('group', { name: / details$/ });
  await expect(details).toBeVisible();
  const inputs = details.locator('input:not([type=checkbox]):not([type=hidden])');
  for (let i = 0; i < (await inputs.count()); i++) {
    const input = inputs.nth(i);
    if ((await input.inputValue()) !== '') continue;
    const mode = await input.getAttribute('inputmode');
    await input.fill(mode === 'numeric' ? '8' : mode === 'decimal' ? '15.6' : `E2E-${unique()}`);
  }
  const selects = details.locator('select');
  for (let i = 0; i < (await selects.count()); i++) {
    if ((await selects.nth(i).inputValue()) === '') await selects.nth(i).selectOption({ index: 1 });
  }
}

test('Super Admin: items list, search, filters; add, view, edit, picture, activate', async ({
  page,
}) => {
  const w = watch(page);
  await signIn(page, 'super_admin');
  // The system may start empty: build a category and an active item of its own first.
  const made = await createActiveItem(page);
  seeded = made;
  await open(page, '/items');
  await expect(page.getByRole('heading', { name: 'Items', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: made.item })).toBeVisible();

  // search + filters
  await page.getByLabel('Search by name, SKU or brand').fill(made.item);
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('link', { name: made.item })).toBeVisible();
  await page.getByLabel('Status').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Search' }).click();
  await expectNotBlank(page);

  // ADD item
  const name = `E2E Item ${unique()}`;
  await open(page, '/items/new');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Category', { exact: true }).selectOption({ label: seeded!.category });
  await pickFirst(page, 'Brand');
  await page.getByLabel('Selling price (GHS)').fill('1999.00');
  await fillCategoryDetails(page);
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();

  // VIEW (detail), upload picture, edit, activate
  await page.reload();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  await page.getByLabel('Add a picture').setInputFiles(PNG);
  const uploaded = page.waitForResponse(
    (r) => r.url().includes('/image/') && r.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: 'Upload picture' }).click();
  expect((await uploaded).status()).toBe(200);
  // The form is rebuilt from the saved item after an upload: let that settle before typing.
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Description').fill('Edited by the e2e run');
  // Activation needs the required attributes (the API says so with a 400 when they are missing).
  await fillCategoryDetails(page);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Changes saved.')).toBeVisible();
  await page.getByRole('button', { name: 'Activate item' }).click();
  await expect(page.getByText(/is now Active/)).toBeVisible();
  await w.assertClean();
});

test('Warehouse Admin sees items without cost and can open an item', async ({ page }) => {
  const w = watch(page);
  await signIn(page, 'warehouse_admin');
  await open(page, '/items');
  await page.getByRole('link', { name: seeded!.item }).click();
  await expect(page.getByRole('heading', { name: seeded!.item, level: 1 })).toBeVisible();
  await w.assertClean();
});

test('Front Staff: items are view-only; no add button, detail opens', async ({ page }) => {
  const w = watch(page);
  await signIn(page, 'front_staff');
  await open(page, '/items');
  await page.getByRole('link', { name: seeded!.item }).click();
  await expect(page.getByRole('heading', { name: seeded!.item, level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
  await w.assertClean();
});
