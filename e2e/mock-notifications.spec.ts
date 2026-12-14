import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { go, LOGINS, signIn } from './mock-helpers';

// F19.1 in mock mode at phone width: the notification centre page and the bell.
test.use({ viewport: { width: 360, height: 740 } });

const noSideways = async (page: Page) =>
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);

test('the notification centre is empty on a fresh system and fits 360 px', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.front_staff);
  await go(page, '/notifications');
  await expect(page.getByRole('heading', { level: 1, name: 'Notifications' })).toBeVisible();
  await expect(page.getByText('No notifications yet')).toBeVisible();
  for (const name of ['Mark all as read']) {
    const box = await page.getByRole('button', { name }).boundingBox();
    expect(box!.height, name).toBeGreaterThanOrEqual(44);
  }
  await noSideways(page);
});

test('the bell opens the list and links to the centre', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.branch_admin);
  await page.getByRole('button', { name: /^Notifications, \d+\+? unread$/ }).click();
  await page.getByRole('link', { name: 'See all notifications' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Notifications' })).toBeVisible();
  await expect(page.getByLabel('Show')).toBeVisible();
  await expect(page.getByLabel('Kind')).toBeVisible();
  await noSideways(page);
});
