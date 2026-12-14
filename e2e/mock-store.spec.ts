import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { go, LOGINS, signIn } from './mock-helpers';

// FST5.1 in mock mode at phone width (360 px): the Store section, an editor, the schedule and the preview link.
test.use({ viewport: { width: 360, height: 740 } });

const noSideways = async (page: Page) =>
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);

const tall = async (page: Page, name: string | RegExp) => {
  const box = await page.getByRole('button', { name }).first().boundingBox();
  expect(box!.height, String(name)).toBeGreaterThanOrEqual(44);
};

test('Website Admin lands on Store content, creates a page, schedules it and makes a preview link', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.website_admin);
  await expect(page.getByRole('heading', { level: 1, name: 'Store content' })).toBeVisible();
  await expect(page.getByText('Back to school laptops')).toBeVisible();
  await noSideways(page);

  // New block: the form is reachable by keyboard and its button is a full-size tap target.
  const form = page.getByRole('form', { name: 'New block' });
  await form.getByLabel('Kind').selectOption('page');
  await form.getByLabel('Title').fill('Terms of sale');
  await form.getByLabel('Slug').fill('terms');
  await tall(page, 'Create draft');
  await form.getByLabel('Slug').press('Tab');
  await expect(page.getByRole('button', { name: 'Create draft' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Terms of sale' })).toBeVisible();
  await expect(page.getByText('Draft', { exact: true }).first()).toBeVisible();
  await noSideways(page);

  await page.getByLabel('Text', { exact: true }).fill('Goods are sold as described.');
  await tall(page, 'Save changes');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved as version 2.')).toBeVisible();

  // Schedule for a future date: state reads Scheduled in words.
  await page.getByLabel('Go live at').fill('2099-01-01T09:00');
  await tall(page, 'Schedule');
  await page.getByRole('button', { name: 'Schedule' }).click();
  await expect(page.getByText(/State: Scheduled/)).toBeVisible();

  // Preview link: shown once, with a way to copy.
  await tall(page, 'Make a preview link');
  await page.getByRole('button', { name: 'Make a preview link' }).click();
  await expect(page.getByText('This link is shown once. Copy it now.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();
  await noSideways(page);

  // Versions and a rollback behind a confirm.
  await page.getByRole('button', { name: 'Go back to the previous version' }).click();
  await page.getByRole('button', { name: 'Go back', exact: true }).click();
  await expect(page.getByText(/Rolled back to version 1/)).toBeVisible();
});

test('picture upload needs alt text at 360 px', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.super_admin);
  await page.getByRole('button', { name: 'open drawer' }).click();
  await page.getByRole('link', { name: 'Store', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Store content' })).toBeVisible();
  await page.getByRole('link', { name: 'Edit Free delivery in Accra this week' }).click();
  await page.getByLabel('Upload a picture').setInputFiles({
    name: 'van.png',
    mimeType: 'image/png',
    buffer: Buffer.from('89504e470d0a1a0a', 'hex'),
  });
  await page.getByRole('button', { name: 'Upload picture' }).click();
  await expect(page.getByText('Describe the picture for people who cannot see it.')).toBeVisible();
  await page.getByLabel('Alt text for the new picture').fill('A delivery van');
  await page.getByRole('button', { name: 'Upload picture' }).click();
  await expect(page.getByRole('img', { name: 'A delivery van' })).toBeVisible();
  await noSideways(page);
});

test('a branch user has no Store link and the address shows the 403 page', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.branch_admin);
  await page.getByRole('button', { name: 'open drawer' }).click();
  await expect(page.getByRole('link', { name: 'Store', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await go(page, '/store');
  await expect(page.getByRole('heading', { level: 1, name: '403: Not allowed' })).toBeVisible();
});
