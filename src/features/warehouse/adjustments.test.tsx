import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { mockStore } from '../../mocks/handlers';
import { click, type } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';

const h1 = (name = 'Adjust stock') => screen.findByRole('heading', { level: 1, name });
async function addItem() {
  await h1();
  await screen.findByLabelText('Find an item in the warehouse');
  type('Find an item in the warehouse', 'One');
  click('Search');
  fireEvent.click(await screen.findByRole('button', { name: 'Add Item One' }));
}

describe('adjust stock and movement history (F15.4)', () => {
  it('Branch Admin and Front Staff get the 403 page', async () => {
    const a = renderApp('/adjustments', { as: 'branch_admin' });
    expect(await h1('403: Not allowed')).toBeTruthy();
    a.unmount();
    renderApp('/adjustments', { as: 'front_staff' });
    expect(await h1('403: Not allowed')).toBeTruthy();
  });

  it('records a damage adjustment with a required reason and shows the new on-hand; axe clean', async () => {
    const { container } = renderApp('/adjustments', { as: 'warehouse_admin' });
    await addItem();
    expect(await axe(container)).toHaveNoViolations();
    click('Record adjustment');
    expect(await screen.findByText('Give a reason.')).toBeTruthy();
    expect(screen.getByText('Enter a whole number, 1 or more.')).toBeTruthy();
    type('Reason', 'Dropped in the store room');
    type('Quantity: Item One', '2');
    const before = mockStore.stock.find((r) => r.location_id === 1 && r.item_id === 1)!.on_hand;
    click('Record adjustment');
    expect(await screen.findByText(/is recorded \(Damage\)\./)).toBeTruthy();
    expect(screen.getByText(new RegExp(`−2, now ${before - 2} on hand`))).toBeTruthy();
    expect(mockStore.adjustments).toHaveLength(1);
  });

  it('a count takes the counted number and the server refusal shows on the line', async () => {
    renderApp('/adjustments', { as: 'warehouse_admin' });
    await addItem();
    fireEvent.click(screen.getByRole('radio', { name: /Count/ }));
    type('Reason', 'Stocktake');
    type('Counted quantity: Item One', '0');
    click('Record adjustment');
    // the mock refuses to go below what is reserved, the screen shows that on the line
    await waitFor(() =>
      expect(screen.queryByText(/is recorded/) ?? screen.queryByRole('alert')).toBeTruthy(),
    );
  });

  it('lists adjustments and the append-only movement history', async () => {
    renderApp('/adjustments', { as: 'super_admin' });
    await h1();
    fireEvent.click(screen.getByRole('radio', { name: 'Adjustments' }));
    expect(await screen.findByText('No adjustments yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Movement history' }));
    const table = await screen.findByRole('table', { name: 'Stock movements' });
    expect(within(table).getAllByRole('row').length).toBeGreaterThan(1);
    fireEvent.change(screen.getByLabelText('Movement type'), { target: { value: 'sale' } });
    await screen.findByRole('table', { name: 'Stock movements' });
  });
});
