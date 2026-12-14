import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { mockStore } from '../../mocks/handlers';
import { click, type } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';
import { attrQuery } from './AttributeFilters';

/** Category One gets one attribute of each type searchable, and two shown in the list. */
function configure() {
  const attrs = mockStore.categories[0].attributes;
  for (const a of attrs) {
    if (
      ['size_cm', 'finish', 'fragile', 'tags', 'model_name', 'weight_kg', 'grade'].includes(
        a.internal_key,
      )
    )
      a.is_searchable = true;
    if (['model_name', 'size_cm'].includes(a.internal_key)) a.show_in_list = true;
  }
}
const h1 = () => screen.findByRole('heading', { level: 1, name: 'Items' });
async function pickCategory(name: string) {
  await screen.findByRole('option', { name });
  fireEvent.change(screen.getByLabelText('Category'), {
    target: { value: String(mockStore.categories.find((c) => c.name === name)!.id) },
  });
}

describe('attrQuery', () => {
  it('builds single values and min and max ranges and leaves empty fields out', () => {
    expect(
      attrQuery({ finish: 'Matte', 'size_cm:min': '5', 'size_cm:max': '', color: ' ' }),
    ).toEqual({
      finish: 'Matte',
      size_cm: { min: '5' },
    });
  });
});

describe('items list: category columns and type-aware filters (F11.3)', () => {
  it('shows one filter per searchable attribute by its type, and none for a category with none; axe clean', async () => {
    configure();
    const { container } = renderApp('/items', { as: 'super_admin' });
    await h1();
    expect(screen.queryByLabelText('Finish')).toBeNull(); // no category yet: no attribute filters
    await pickCategory('Category One');
    // select, select (grade), yes/no, multiselect, number range, decimal range, text
    expect((await screen.findByLabelText('Finish')).tagName).toBe('SELECT');
    expect(screen.getByLabelText('Fragile').tagName).toBe('SELECT');
    expect(screen.getByLabelText('Tags').tagName).toBe('SELECT');
    expect(screen.getByLabelText('Size (cm): from')).toBeTruthy();
    expect(screen.getByLabelText('Size (cm): to')).toBeTruthy();
    expect(screen.getByLabelText('Weight (kg): from')).toBeTruthy();
    expect(screen.getByLabelText('Model').tagName).toBe('INPUT');
    expect(await axe(container)).toHaveNoViolations();
    await pickCategory('Category Two');
    await waitFor(() => expect(screen.queryByLabelText('Finish')).toBeNull());
    expect(screen.queryByLabelText('Size (cm): from')).toBeNull();
  });

  it('the shown columns follow the show-in-list flags of the chosen category, with no hard-coded field', async () => {
    configure();
    renderApp('/items', { as: 'super_admin' });
    await h1();
    expect(screen.queryByRole('columnheader', { name: 'Size (cm)', hidden: true })).toBeNull();
    await pickCategory('Category One');
    click('Search');
    const table = await screen.findByRole('table', { name: 'Items' });
    await waitFor(() =>
      expect(
        within(table)
          .getAllByRole('columnheader', { hidden: true })
          .map((h) => h.textContent),
      ).toContain('Size (cm)'),
    );
    const heads = within(table)
      .getAllByRole('columnheader', { hidden: true })
      .map((h) => h.textContent);
    expect(heads).toContain('Model');
    expect(heads).not.toContain('Grade'); // searchable but not flagged to show
    await pickCategory('Category Two');
    click('Search');
    await waitFor(() =>
      expect(
        within(screen.getByRole('table', { name: 'Items' }))
          .queryAllByRole('columnheader', { hidden: true })
          .map((h) => h.textContent),
      ).not.toContain('Size (cm)'),
    );
  });

  it('sends the attribute filters to the API and the list narrows to what matches', async () => {
    configure();
    const asked: string[] = [];
    const { server } = await import('../../mocks/server');
    server.events.on('request:start', ({ request }) => {
      if (request.url.includes('/costed-items/') || request.url.includes('/api/v1/items/?'))
        asked.push(decodeURIComponent(request.url));
    });
    renderApp('/items', { as: 'branch_admin' });
    await h1();
    await pickCategory('Category One');
    type('Size (cm): from', '9');
    click('Search');
    await screen.findByText('No items match');
    expect(
      asked.some((u) => u.includes('attr[size_cm][min]=9') && u.includes('category_id=1')),
    ).toBe(true);
    type('Size (cm): from', '5');
    type('Size (cm): to', '9');
    click('Search');
    expect(await screen.findByText('Item One')).toBeTruthy();
    expect(asked.some((u) => u.includes('attr[size_cm][max]=9'))).toBe(true);
  });
});
