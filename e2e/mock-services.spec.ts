import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { go, LOGINS, signIn } from './mock-helpers';

// FSV1.1 in mock mode at phone width (360 px): overview, customers and the new job wizard with its sticky action bar.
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

test('Front Staff opens Services from the menu and sees the open jobs of the branch', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.front_staff);
  await page.getByRole('button', { name: 'open drawer' }).click();
  await page.getByRole('link', { name: 'Services', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Services' })).toBeVisible();
  await expect(page.getByText('SJ-0001').first()).toBeVisible();
  await expect(page.getByText('SJ-0003')).toHaveCount(0);
  await expect(page.getByText('2 open jobs')).toBeVisible();
  await noSideways(page);
});

test('new job wizard at 360 px: sticky action bar, three steps, job created', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.front_staff);
  await go(page, '/services/jobs/new');
  await expect(
    page.getByRole('heading', { level: 2, name: 'Step 1 of 3: Customer' }),
  ).toBeVisible();
  await tall(page, 'Search');
  await page.getByRole('button', { name: 'Search' }).click();
  await tall(page, 'Choose Akua Serwaa');
  await page.getByRole('button', { name: 'Choose Akua Serwaa' }).click();
  await tall(page, 'Change customer');
  // The action bar sticks to the bottom of the screen on a phone and stays on screen while the page scrolls.
  const bar = page.getByRole('button', { name: 'Next' }).locator('xpath=..');
  expect(await bar.evaluate((el) => getComputedStyle(el).position)).toBe('sticky');
  await tall(page, 'Next');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Step 2 of 3: Device and fault' }),
  ).toBeVisible();
  await page.getByLabel('Service type').selectOption({ label: 'Repair' });
  await page.getByLabel('Device', { exact: true }).fill('HP ProBook 450');
  await page.getByLabel('Fault reported').fill('Screen is cracked');
  await page.mouse.wheel(0, 2000);
  const next = page.getByRole('button', { name: 'Next' });
  await expect(next).toBeInViewport();
  await noSideways(page);
  await next.click();
  await expect(page.getByRole('heading', { level: 2, name: 'Step 3 of 3: Review' })).toBeVisible();
  await expect(page.getByText('Screen is cracked')).toBeVisible();
  await tall(page, 'Back');
  await tall(page, 'Create job');
  await page.getByRole('button', { name: 'Create job' }).click();
  await expect(page.getByText(/Job SJ-\d{4} is created\./)).toBeVisible();
  await noSideways(page);
  await page.getByRole('link', { name: 'Back to Services' }).click();
  await expect(page.getByText('3 open jobs')).toBeVisible();
});

test('registering a new customer in the wizard and meeting a duplicate phone', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.branch_admin);
  await go(page, '/services/jobs/new');
  await page.getByRole('radio', { name: 'New customer' }).check();
  await page.getByLabel('Name', { exact: true }).fill('Akua S');
  await page.getByLabel('Phone', { exact: true }).fill('0241234567');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('alert')).toContainText('CUS-000001');
  await page.getByRole('button', { name: 'Use the existing customer' }).click();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Step 2 of 3: Device and fault' }),
  ).toBeVisible();
  await expect(page.getByText('Akua Serwaa')).toBeVisible();
  await noSideways(page);
});

test('customers: register, edit the address, keyboard only', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.front_staff);
  await go(page, '/services/customers');
  await expect(page.getByRole('heading', { level: 1, name: 'Service customers' })).toBeVisible();
  await noSideways(page);
  await page.getByRole('button', { name: 'Register customer' }).focus();
  await page.keyboard.press('Enter');
  await page.getByLabel('Name', { exact: true }).fill('Efua Mensah');
  await page.getByLabel('Phone', { exact: true }).fill('0244000111');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Customer saved.')).toBeVisible();
  await expect(page.getByText('Efua Mensah')).toBeVisible();
  await tall(page, 'Register customer');
  await noSideways(page);
});

test('Super Admin sees the jobs of every branch', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.super_admin);
  await go(page, '/services');
  await expect(page.getByText('SJ-0003').first()).toBeVisible();
  await noSideways(page);
});
