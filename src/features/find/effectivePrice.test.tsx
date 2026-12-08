import { describe, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderApp } from '../../test/renderApp';

describe('effective price shown the same way everywhere (F15.2)', () => {
  it('Find: other branches show their list (maximum) price only, never a minimum or a range', async () => {
    renderApp('/find', { as: 'branch_admin' });
    fireEvent.click(
      await screen.findByRole('button', { name: /Show other locations for Item One/ }),
    );
    const list = await screen.findAllByText(/List price GHS \d+\.\d{2}|No price yet/);
    const box = list[0].closest('ul') as HTMLElement;
    expect(
      within(box).getAllByText(/List price GHS \d+\.\d{2}|No price yet/).length,
    ).toBeGreaterThan(0);
    expect(box.textContent).not.toMatch(/minimum|range|cost/i);
  });

  it('Item detail: the other locations list shows the same wording', async () => {
    renderApp('/items/1', { as: 'super_admin' });
    const section = await screen.findByRole('region', { name: 'Other locations' });
    expect(section.textContent).toMatch(/List price GHS \d+\.\d{2}|No price yet/);
    expect(section.textContent).not.toMatch(/minimum/i);
  });
});
