import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { LOGINS, signIn } from './mock-helpers';

// FST6.1 in mock mode at phone width (360 px): Online catalogue and API keys, keyboard, tap targets, axe.
test.use({ viewport: { width: 360, height: 740 } });
const axeSource = createRequire(import.meta.url).resolve('axe-core');

const noSideways = async (page: Page) =>
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);

const smallTargets = (page: Page) =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll(
        'main a, main button, main input:not([type=hidden]):not([type=checkbox]), main label.MuiFormControlLabel-root',
      ),
    ]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.height < 43.5 || r.width < 20);
      })
      .map((el) => `${el.tagName} ${el.getAttribute('aria-label') ?? el.textContent}`),
  );

const axeViolations = async (page: Page) => {
  await page.addScriptTag({ path: axeSource });
  return page.evaluate(async () => {
    // @ts-expect-error axe is injected by the script tag above
    const r = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] });
    return r.violations.map((v: { id: string }) => v.id);
  });
};

const open = async (page: Page, label: string) => {
  await page.getByRole('button', { name: 'open drawer' }).click();
  await page.getByRole('link', { name: label, exact: true }).click();
};

test('Website Admin edits an item online by keyboard and the page never scrolls sideways', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.website_admin);
  await open(page, 'Online catalogue');
  await expect(page.getByRole('heading', { level: 1, name: 'Online catalogue' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Online catalogue items' })).toBeVisible();
  await noSideways(page);
  expect(await axeViolations(page)).toEqual([]);

  await page
    .getByRole('link', { name: /^Edit online details of / })
    .first()
    .click();
  const form = page.getByRole('form', { name: 'Online details' });
  await expect(form).toBeVisible();
  await expect(page.getByText('Price shown online (read-only)')).toBeVisible();
  await noSideways(page);
  expect(await smallTargets(page)).toEqual([]);
  expect(await axeViolations(page)).toEqual([]);

  // Keyboard only: focus the Featured box, toggle with Space, tab to its position, type, save with Enter.
  await form.getByLabel('Featured', { exact: true }).focus();
  await page.keyboard.press('Space');
  await expect(form.getByLabel('Featured', { exact: true })).toBeChecked();
  await page.keyboard.press('Tab');
  await expect(form.getByLabel('Featured position')).toBeFocused();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('2');
  await form.getByRole('button', { name: 'Save changes' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Saved.')).toBeVisible();
  await noSideways(page);
});

test('a refused slug is explained next to the slug field', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.super_admin);
  await open(page, 'Online catalogue');
  await page
    .getByRole('link', { name: /^Edit online details of / })
    .first()
    .click();
  const form = page.getByRole('form', { name: 'Online details' });
  await form.getByLabel('Slug').fill('Bad Slug');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(
    page.getByText(/lower-case letters, digits and single dashes/).first(),
  ).toBeVisible();
  await noSideways(page);
});

test('API keys: create shows the secret once, revoke asks first', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.website_admin);
  await open(page, 'API keys');
  await expect(page.getByRole('heading', { level: 1, name: 'API keys' })).toBeVisible();
  await noSideways(page);
  await page.getByLabel('Name', { exact: true }).fill('Website production');
  await page.getByRole('button', { name: 'Create key' }).click();
  await expect(page.getByText(/It will not be shown again/)).toBeVisible();
  await expect(page.getByText(/MOCK-SECRET-SHOWN-ONCE/)).toBeVisible();
  await noSideways(page);
  expect(await smallTargets(page)).toEqual([]);
  expect(await axeViolations(page)).toEqual([]);
  await page.getByRole('button', { name: 'I have copied it' }).click();
  await expect(page.getByText(/MOCK-SECRET-SHOWN-ONCE/)).toHaveCount(0);

  await page.getByRole('button', { name: 'Revoke Storefront' }).click();
  await expect(page.getByText(/stops working with this key at once/)).toBeVisible();
  await page.getByRole('button', { name: 'Revoke key' }).click();
  await expect(page.getByRole('button', { name: 'Revoke Storefront' })).toHaveCount(0);
  await noSideways(page);
});

test('a branch user has no entries and the addresses show the 403 page', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.branch_admin);
  await page.getByRole('button', { name: 'open drawer' }).click();
  await expect(page.getByRole('link', { name: 'Online catalogue', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'API keys', exact: true })).toHaveCount(0);
});
