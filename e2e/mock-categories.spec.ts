import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { go, goTo, LOGINS, openNav, signIn } from './mock-helpers';

const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const tall = async (page: Page, name: string) => {
  const box = await page.getByRole('button', { name }).boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
};

test('Super Admin manages categories with the keyboard; the item form follows; no sideways scroll', async ({
  page,
}) => {
  await signIn(page, LOGINS.super_admin);
  await goTo(page, 'Categories');
  await expect(page.getByRole('heading', { level: 1, name: 'Category Manager' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Categories' })).toBeVisible();
  await expect(
    page.getByText('10 attributes: Type, Model, Part number (MPN) and 7 more'),
  ).toBeVisible();
  expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);

  await page.getByRole('button', { name: 'Add a category' }).click();
  // the add form fits the screen and its fields are tall enough to tap
  expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);
  for (const label of ['Internal key', 'Category name']) {
    const box = await page.getByLabel(label).boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  // A real Enter key press in a field submits the form: first the inline key check...
  await page.getByLabel('Internal key').fill('Bad Key');
  await page.getByLabel('Category name').fill('Monitor');
  await page.getByLabel('Category name').press('Enter');
  await expect(page.getByText(/Use lower-case letters, digits and hyphens/).first()).toBeVisible();
  // ... then the save, with the key from the form.
  await page.getByLabel('Internal key').fill('monitor');
  await page.getByLabel('Internal key').press('Enter');
  await expect(page.getByText('Category saved.')).toBeVisible();
  await expect(page.getByText('Monitor', { exact: true })).toBeVisible();
  await expect(page.getByText('No attributes')).toBeVisible();
  expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);

  // a duplicate name is a field error from the 409
  await page.getByRole('button', { name: 'Add a category' }).click();
  await page.getByLabel('Internal key').fill('screen');
  await page.getByLabel('Category name').fill('monitor');
  await page.getByLabel('Category name').press('Enter');
  await expect(page.getByLabel('Category name')).toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('button', { name: 'Cancel' }).click();

  // every action button is at least 44 px tall
  await tall(page, 'Edit Monitor');
  await tall(page, 'Move Monitor up');
  const attributes = await page.getByRole('link', { name: 'Attributes of Monitor' }).boundingBox();
  expect(attributes?.height ?? 0).toBeGreaterThanOrEqual(44);

  await page.getByRole('button', { name: 'Deactivate Monitor' }).click();
  await page.getByRole('button', { name: 'Yes, deactivate' }).click();
  await expect(page.getByText('Monitor is now deactivated.')).toBeVisible();

  await go(page, '/items/new');
  const options = page.getByLabel('Category').locator('option');
  await expect(options.filter({ hasText: 'Category One' }).first()).toBeAttached();
  await expect(options.filter({ hasText: 'Monitor' })).toHaveCount(0);
});

test('attribute manager: add a select attribute, reorder with Up and keep focus, deactivate; item form shows it', async ({
  page,
}) => {
  await signIn(page, LOGINS.super_admin);
  await go(page, '/categories/3/attributes');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Attributes of Category Three' }),
  ).toBeVisible();
  await expect(page.getByRole('table', { name: 'Attributes' })).toBeVisible();
  expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);

  await page.getByRole('button', { name: 'Add an attribute' }).click();
  expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);
  for (const label of ['Internal key', 'Data type', 'Attribute name']) {
    const box = await page.getByLabel(label).boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  await page.getByLabel('Internal key').fill('colour');
  await page.getByLabel('Data type').selectOption('select');
  await page.getByLabel('Attribute name').fill('Colour');
  await page.getByLabel('Options').fill('Black\nSilver');
  expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Save attribute' }).click();
  await expect(page.getByText('Attribute saved.')).toBeVisible();
  await expect(page.getByText('Black, Silver')).toBeVisible();
  expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);

  // Up moves the last row; focus stays on a move button so the key can be pressed again
  const up = page.getByRole('button', { name: 'Move Colour up' });
  await up.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Move Colour up' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Move Colour up' })).toBeFocused();

  await page.getByRole('button', { name: 'Deactivate Colour' }).click();
  await page.getByRole('button', { name: 'Yes, deactivate' }).click();
  await expect(page.getByText('Colour is now deactivated.')).toBeVisible();
  await page.getByRole('button', { name: 'Activate Colour' }).click();
  await expect(page.getByText('Colour is now active.')).toBeVisible();

  // the item form for the category offers it, as a Choose-one list
  await go(page, '/items/new');
  await page.getByLabel('Category').selectOption({ label: 'Category Three' });
  await expect(page.getByLabel('Colour')).toBeVisible();
  await expect(page.getByLabel('Colour').locator('option')).toHaveText([
    'Not set',
    'Black',
    'Silver',
  ]);
  expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);
});

test('Front Staff has no Categories item in the menu and gets the 403 page on the address', async ({
  page,
}) => {
  await signIn(page, LOGINS.front_staff);
  const nav = await openNav(page);
  await expect(nav.getByText('Categories')).toHaveCount(0);
  // close the phone drawer, which hides the page from assistive tech while it is open
  await page.keyboard.press('Escape');
  await go(page, '/categories/1/attributes');
  await expect(page.getByRole('heading', { level: 1, name: '403: Not allowed' })).toBeVisible();
});
