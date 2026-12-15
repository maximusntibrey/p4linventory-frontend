import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { go, LOGINS, signIn } from './mock-helpers';

// FSV1.2 in mock mode at phone width (360 px): the job screen, quote, payments, parts, printing, keyboard.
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

test('Front Staff opens a job from the list; the screen fits 360 px with 44 px buttons', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.front_staff);
  await go(page, '/services');
  await page.getByRole('link', { name: 'Open job SJ-0002' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'SJ-0002' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Quote' })).toBeVisible();
  await expect(page.getByText('Revision 1 (SQ-0002-1)')).toBeVisible();
  await noSideways(page);
  await tall(page, 'Record customer approval');
  await tall(page, 'Move to Approved');
  await tall(page, 'Edit job details');
  // Role-aware: Front Staff has no cost block and no audit trail.
  await expect(page.getByRole('heading', { name: 'Cost and margin' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Audit trail' })).toHaveCount(0);
});

test('approve the quote, take a deposit, download the receipt: all at 360 px', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.front_staff);
  await go(page, '/services/jobs/2');
  await page.getByRole('button', { name: 'Record customer approval' }).click();
  const dialog = page.getByRole('dialog', { name: 'Approve SQ-0002-1' });
  await dialog.getByLabel('Name of the person who approved').fill('Kojo Annan');
  await noSideways(page);
  await dialog.getByRole('button', { name: 'Record approval' }).click();
  await expect(page.getByText('Approved by the customer')).toBeVisible();

  await page.getByLabel('What is this').selectOption('deposit');
  await page.getByLabel('Amount (GHS)').fill('100.00');
  await page.getByRole('button', { name: 'Record payment' }).click();
  await expect(page.getByText('SR-0001 recorded: GHS 100.00.')).toBeVisible();
  await noSideways(page);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download receipt SR-0001 (PDF)' }).click();
  expect((await download).suggestedFilename()).toBe('SR-0001.pdf');

  const intake = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Intake receipt (PDF)' }).click();
  expect((await intake).suggestedFilename()).toContain('SJ-0002');
});

test('overpayment is refused with the server wording and nothing is recorded', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.front_staff);
  await go(page, '/services/jobs/2');
  await page.getByLabel('What is this').selectOption('deposit');
  await page.getByLabel('Amount (GHS)').fill('900.00');
  await page.getByRole('button', { name: 'Record payment' }).click();
  await expect(page.getByRole('alert').first()).toContainText('above the quote');
  await expect(page.getByText('No payments yet')).toBeVisible();
});

test('parts: issue from stock, cost columns only for a role the API gives cost to', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.branch_admin);
  await go(page, '/services/jobs/2');
  await page.getByLabel("Find a part in this branch's stock").fill('Item');
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('button', { name: 'Add Item One' }).click();
  await page.getByLabel('Quantity', { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Issue part' }).click();
  await expect(page.getByText(/1 issued, 0 returned, 1 on the job/)).toBeVisible();
  await expect(page.getByText('GHS 900.00').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Cost and margin' })).toBeVisible();
  await noSideways(page);
});

test('keyboard only: open a move sheet with Enter, close it with Escape, focus comes back', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.front_staff);
  await go(page, '/services/jobs/1');
  const opener = page.getByRole('button', { name: 'Move to Diagnosing' });
  await opener.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Move to Diagnosing' })).toBeVisible();
  await noSideways(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(opener).toBeFocused();
  // Enter in the sheet's only form submits it; the status changes without a mouse.
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Move to Diagnosing' }).last().focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Diagnosing').first()).toBeVisible();
});

test('quote editor at 360 px: lines stack, Save draft and Issue stay reachable', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, LOGINS.super_admin);
  await go(page, '/services/jobs/2');
  await page.getByRole('button', { name: 'New revision' }).click();
  await page.getByLabel('Why does the quote change').fill('Part is dearer');
  await page.getByRole('button', { name: 'Create the draft' }).click();
  const editor = page.getByRole('form', { name: 'Edit quote revision 2' });
  await expect(editor).toBeVisible();
  await noSideways(page);
  await editor.getByLabel('Unit price of line 1 (GHS)').fill('175.00');
  await tall(page, 'Save draft');
  await editor.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText(/Draft saved/)).toBeVisible();
  await page.getByRole('button', { name: 'Issue revision 2' }).click();
  await expect(page.getByText('Revision 2 (SQ-0002-2)')).toBeVisible();
  await noSideways(page);
});
