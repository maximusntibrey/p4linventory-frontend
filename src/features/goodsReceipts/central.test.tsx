import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { renderApp } from '../../test/renderApp';

describe('central warehouse user', () => {
  it('lands on the first menu screen, not a dashboard, 403 or blank page', async () => {
    renderApp('/', { as: 'central_warehouse' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Stock' })).toBeTruthy();
    expect(screen.queryByText(/403/)).toBeNull();
  });

  it('sees receipts read-only and without cost; axe clean', async () => {
    const { container } = renderApp('/receive-stock', { as: 'central_warehouse' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Receipts' })).toBeTruthy();
    expect(await screen.findByText(/GRN-000001/)).toBeTruthy();
    expect(screen.queryByText(/GHS/)).toBeNull();
    expect(screen.queryByRole('button', { name: /review receipt/i })).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('the dispatch list offers the assignment to branches (action dispatches.create, F13.6) and no branch transfer', async () => {
    renderApp('/dispatch', { as: 'central_warehouse' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Dispatch' })).toBeTruthy();
    // the side navigation also lists the page, so look in the page itself
    const main = within(await screen.findByRole('main'));
    expect(await main.findByRole('link', { name: 'Assign to branches' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Transfer stock' })).toBeNull();
  });

  it('Warehouse Admin still records receipts', async () => {
    renderApp('/receive-stock', { as: 'warehouse_admin' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Receive stock' })).toBeTruthy();
  });
});
