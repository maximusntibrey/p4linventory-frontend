import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { go, LOGINS, openNav, signIn } from './mock-helpers';

// Day 15 owner extra: every route at the five widths the shop uses (phone 360 and 390, tablet 768 and 820,
// small laptop 1024): no sideways page scroll, nothing wider than the screen, tap targets of 44 px or more,
// the navigation reachable, and no WCAG A/AA violation found by axe.
const axeSource = createRequire(import.meta.url).resolve('axe-core');

const WIDTHS = [360, 390, 768, 820, 1024] as const;
const ROUTES = [
  '/',
  '/account/password',
  '/warehouse',
  '/audit-logs',
  '/shortfalls',
  '/reports',
  '/price-requests',
  '/assignments',
  '/adjustments',
  '/branch-adjustments',
  '/sell',
  '/sales',
  '/sales/1',
  '/sales/2',
  '/items/import',
  '/find',
  '/goods-receipts',
  '/dispatches',
  '/dispatches/new',
  '/assignments/new',
  '/transfers/new',
  '/customers',
  '/customers/1',
  '/notifications',
  '/services',
  '/services/customers',
  '/services/jobs/new',
  '/receive',
  '/receive/1',
  '/items',
  '/items/new',
  '/items/1',
  '/stock',
  '/branches',
  '/categories',
  '/users',
  '/users/new',
  '/users/1',
  '/no-such-page',
];

/** Anything visible that pokes out of the screen, and every touch control under 44 px (inline text links are exempt). */
async function measure(page: Page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const out: { wide: string[]; small: string[] } = { wide: [], small: [] };
    const name = (el: Element) =>
      `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)}"`;
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
    };
    const clippedByScroller = (el: Element) => {
      for (let p = el.parentElement; p; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if (o === 'auto' || o === 'scroll' || o === 'hidden') return true;
      }
      return false;
    };
    for (const el of document.querySelectorAll('main *, header *, nav *')) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.right > vw + 1 && !clippedByScroller(el)) out.wide.push(name(el));
    }
    const controls =
      'a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=menuitem], [role=switch]';
    for (const el of document.querySelectorAll(controls)) {
      if (!visible(el)) continue;
      const s = getComputedStyle(el);
      if (s.display === 'inline' && el.closest('p, li, dd, span[class*=Typography]')) continue; // text link
      if (el.matches('input[type=checkbox], input[type=radio]') && el.closest('label')) continue; // the label is the target
      const r = el.getBoundingClientRect();
      if (r.height < 43.5 || r.width < 43.5)
        out.small.push(`${name(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
}

async function axeViolations(page: Page) {
  await page.addScriptTag({ path: axeSource });
  return page.evaluate(async () => {
    // @ts-expect-error axe is injected by the script tag above
    const r = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] });
    return r.violations.map(
      (v: { id: string; nodes: { target: unknown[] }[] }) =>
        `${v.id}: ${v.nodes
          .slice(0, 3)
          .map((n) => n.target.join(' '))
          .join(' | ')}`,
    );
  });
}

for (const width of WIDTHS) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height: width < 700 ? 740 : 900 } });

    test(`front staff and super admin: every route fits, targets are 44px, axe clean`, async ({
      page,
    }) => {
      test.setTimeout(420_000);
      const problems: string[] = [];
      for (const loginId of [LOGINS.super_admin, LOGINS.front_staff]) {
        await signIn(page, loginId);
        let previous = '';
        for (const path of ROUTES) {
          await go(page, path);
          // Lazy screens keep the old one on show until the new chunk is ready: wait for the title to change.
          await page
            .waitForFunction(
              (was) => (document.querySelector('main h1, main h2')?.textContent ?? '') !== was,
              previous,
              { timeout: 4000 },
            )
            .catch(() => undefined);
          previous =
            (await page
              .locator('main h1, main h2')
              .first()
              .textContent()
              .catch(() => '')) ?? '';
          await expect(page.getByRole('main'), `${loginId} ${path}`).toBeVisible();
          await page.waitForLoadState('networkidle');
          await expect(page.locator('h1, h2').first(), path).toBeVisible();
          await page.waitForTimeout(500); // let the fade-in finish before measuring contrast
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          );
          if (overflow > 0)
            problems.push(`${loginId} ${path}: page scrolls sideways by ${overflow}px`);
          const m = await measure(page);
          if (m.wide.length)
            problems.push(
              `${loginId} ${path}: wider than screen: ${m.wide.slice(0, 4).join('; ')}`,
            );
          if (m.small.length)
            problems.push(
              `${loginId} ${path}: targets under 44px: ${m.small.slice(0, 5).join('; ')}`,
            );
          const a = await axeViolations(page);
          if (a.length) problems.push(`${loginId} ${path}: axe ${a.join(' || ')}`);
        }
      }
      expect(problems).toEqual([]);
    });

    test('share a receipt, then the public receipt page fits, has no navigation and is axe clean', async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await signIn(page, LOGINS.branch_admin);
      await go(page, '/sales/1');
      const share = page.getByRole('region', { name: 'Share RCP-000001' });
      await share.getByRole('button', { name: 'Create secure link' }).click();
      const link = await share.getByLabel('Secure link').inputValue();
      const token = link.split('/r/')[1];
      expect(token).toBeTruthy();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(0);
      expect(await measure(page)).toMatchObject({ wide: [] });
      await go(page, `/r/${token}`);
      await expect(page.getByRole('article', { name: 'Receipt RCP-000001' })).toBeVisible();
      await expect(page.getByRole('navigation')).toHaveCount(0);
      await page.waitForTimeout(500);
      const m = await measure(page);
      expect(m.wide).toEqual([]);
      expect(m.small).toEqual([]);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(0);
      expect(await axeViolations(page)).toEqual([]);
    });

    test('navigation is reachable and reaches a page', async ({ page }) => {
      await signIn(page, LOGINS.super_admin);
      const nav = await openNav(page);
      await expect(nav.getByRole('link', { name: 'Items', exact: true })).toBeVisible();
      await nav.getByRole('link', { name: 'Items', exact: true }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Items' })).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(0);
    });
  });
}
