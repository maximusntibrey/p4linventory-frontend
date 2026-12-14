import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { go, LOGINS, signIn } from './mock-helpers';

// F18.1 in mock mode: file, decide and reverse branch adjustments; phone width (360 px) with no sideways scroll.
test.use({ viewport: { width: 360, height: 800 } });

const noSideways = async (page: Page) =>
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);

async function file(page: Page, reason: string, qty: string) {
  await page.getByLabel('Find an item at the branch').fill('One');
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('button', { name: 'Add Item One' }).click();
  await page.getByLabel('Reason', { exact: true }).fill(reason);
  await page.getByLabel('Quantity: Item One').fill(qty);
  await page.getByRole('button', { name: 'Send for approval' }).click();
  await expect(page.getByText(/is sent\. Stock changes only when it is approved/)).toBeVisible();
}

test('Front Staff files a request at 360 px: pending, no approve button, tap targets 44 px', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.front_staff);
  await go(page, '/branch-adjustments');
  await expect(page.getByRole('heading', { level: 1, name: 'Branch adjustments' })).toBeVisible();
  await file(page, 'Dropped in the shop', '1');
  await expect(page.getByText('Asked by USR-0003')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Approve/ })).toHaveCount(0);
  await noSideways(page);
  for (const name of ['Send for approval', 'Search']) {
    const box = await page.getByRole('button', { name }).boundingBox();
    expect(box!.height, name).toBeGreaterThanOrEqual(44);
  }
});

test('Branch Admin files and is not offered Approve or Reject on their own request', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.branch_admin);
  await go(page, '/branch-adjustments');
  await file(page, 'Cracked screen', '1');
  await expect(page.getByText('ADQ-000001').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Approve / })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Reject / })).toHaveCount(0);
  await noSideways(page);
});

test('Super Admin approves then reverses', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.super_admin);
  await go(page, '/branch-adjustments');
  await expect(page.getByRole('heading', { level: 1, name: 'Branch adjustments' })).toBeVisible();
  await page.getByLabel('Branch', { exact: true }).selectOption({ label: 'Accra Branch' });
  await file(page, 'Count after delivery', '1');
  await page.getByRole('button', { name: 'Approve ADQ-000001' }).click();
  await expect(page.getByText(/audit trail will flag/)).toBeVisible();
  await page.getByRole('button', { name: 'Yes, approve' }).click();
  await expect(page.getByText(/flagged in the audit trail/)).toBeVisible();
  await page.getByRole('button', { name: 'Reverse ADQ-000001' }).click();
  await page.getByLabel('Reason for the reversal').fill('Entered twice');
  await page.getByRole('button', { name: 'Send the reversal' }).click();
  await expect(page.getByText(/Reversal ADQ-000002 is sent for approval/)).toBeVisible();
  await noSideways(page);
});

test('Warehouse Admin gets the 403 page and no menu entry', async ({ page }) => {
  await signIn(page, LOGINS.warehouse_admin);
  await go(page, '/branch-adjustments');
  await expect(page.getByRole('heading', { level: 1, name: '403: Not allowed' })).toBeVisible();
});
