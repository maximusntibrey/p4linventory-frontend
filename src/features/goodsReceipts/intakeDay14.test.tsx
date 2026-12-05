import { describe, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { mockStore } from '../../mocks/handlers';
import { click, type } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';

const h1 = () => screen.findByRole('heading', { level: 1, name: 'Receive stock' });

async function record() {
  await h1();
  type('Supplier', 'Accra Wholesale');
  type('Find an item to receive', 'One');
  click('Search');
  fireEvent.click(await screen.findByRole('button', { name: 'Add Item One' }));
  type('Quantity: Item One', '5');
  type('Unit cost (GHS): Item One', '910.5');
  click('Review receipt');
  await screen.findByRole('heading', { level: 2, name: 'Review' });
}

describe('intake creates unassigned warehouse stock (F14.8, F13.7)', () => {
  it('says on the confirm step and on the result that the stock arrives unassigned, and offers the assignment next; axe clean', async () => {
    const { container } = renderApp('/goods-receipts', { as: 'warehouse_admin' });
    await record();
    expect(screen.getByText(/The stock arrives unassigned in the warehouse/)).toBeTruthy();
    click('Confirm receipt');
    expect(await screen.findByText(/as unassigned stock/)).toBeTruthy();
    expect(screen.getByText(/only when you assign it there and the branch approves/)).toBeTruthy();
    expect(
      within(screen.getByRole('main'))
        .getByRole('link', { name: 'Assign to branches' })
        .getAttribute('href'),
    ).toBe('/assignments/new');
    // on hand grew, nothing reserved: the stock is unassigned
    const row = mockStore.stock.find((r) => r.location_id === 1 && r.item_id === 1)!;
    expect(row.on_hand).toBe(17);
    expect(row.reserved).toBe(2);
    expect(await axe(container)).toHaveNoViolations();
  });
});
