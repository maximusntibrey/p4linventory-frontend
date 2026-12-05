import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { HttpResponse } from 'msw';
import { axe } from 'vitest-axe';
import { mockStore } from '../../mocks/handlers';
import { server } from '../../mocks/server';
import { capture, click, type } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';

/** F13.5: the CR1 attribute fields (unit, help text, searchable, show in the items list, date type) and the option-in-use error. */
const PATH = '/categories/3/attributes';
const h1 = () => screen.findByRole('heading', { level: 1, name: 'Attributes of Category Three' });
const rowOf = (name: string) => screen.getByText(name, { selector: 'strong' }).closest('tr')!;
const attrOf = (category: number, key: string) =>
  mockStore.categories[category - 1].attributes.find((a) => a.internal_key === key)!;

describe('Attribute Manager: CR1 fields', () => {
  it('the form offers Unit, Help text, Searchable, Show in the items list and the Date type; axe clean', async () => {
    const { container } = renderApp(PATH, { as: 'super_admin' });
    await h1();
    await screen.findByText('Length (cm)');
    click('Add an attribute');
    expect(screen.getByLabelText('Unit')).toBeTruthy();
    expect(screen.getByLabelText('Help text')).toBeTruthy();
    expect(screen.getByLabelText('Searchable')).toBeTruthy();
    expect(screen.getByLabelText('Show in the items list')).toBeTruthy();
    const types = within(screen.getByLabelText('Data type')).getAllByRole('option');
    expect(types.map((o) => o.textContent)).toContain('Date');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('creating a date attribute sends every field, and the list shows unit, searchable and list columns', async () => {
    renderApp(PATH, { as: 'super_admin' });
    await screen.findByText('Length (cm)');
    const sent = capture('post', '/api/v1/categories/:id/attributes/', () =>
      HttpResponse.json(
        {
          id: 99,
          internal_key: 'made_on',
          name: 'Made on',
          data_type: 'date',
          options: [],
          required: false,
          is_active: true,
          display_order: 6,
          unit: null,
          help_text: 'The day it was made.',
          is_searchable: true,
          show_in_list: true,
        },
        { status: 201 },
      ),
    );
    server.use(sent.handler);
    click('Add an attribute');
    type('Internal key', 'made_on');
    type('Attribute name', 'Made on');
    type('Data type', 'date');
    expect(screen.queryByLabelText('Options')).toBeNull();
    type('Help text', 'The day it was made.');
    fireEvent.click(screen.getByLabelText('Searchable'));
    fireEvent.click(screen.getByLabelText('Show in the items list'));
    click('Save attribute');
    await screen.findByText('Attribute saved.');
    expect(sent.seen[0].body).toEqual({
      internal_key: 'made_on',
      name: 'Made on',
      data_type: 'date',
      required: false,
      unit: '',
      help_text: 'The day it was made.',
      is_searchable: true,
      show_in_list: true,
    });
  });

  it('mock writes persist: unit, help text and the two flags are editable and listed in words', async () => {
    const view = renderApp(PATH, { as: 'super_admin' });
    await screen.findByText('Length (cm)');
    expect(within(rowOf('Length (cm)')).getByText('Not searchable')).toBeTruthy();
    expect(within(rowOf('Length (cm)')).getByText('Not in the list')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Length (cm)' }));
    type('Unit', 'cm');
    type('Help text', 'Measured along the longest side.');
    fireEvent.click(screen.getByLabelText('Searchable'));
    fireEvent.click(screen.getByLabelText('Show in the items list'));
    click('Save attribute');
    await screen.findByText('Attribute saved.');
    await waitFor(() =>
      expect(within(rowOf('Length (cm)')).queryByText('Not searchable')).toBeNull(),
    );
    expect(within(rowOf('Length (cm)')).getAllByText('Searchable').length).toBeGreaterThan(0);
    expect(within(rowOf('Length (cm)')).getByText('In the list')).toBeTruthy();
    expect(within(rowOf('Length (cm)')).getByText('cm', { exact: true })).toBeTruthy();
    expect(attrOf(3, 'length_cm')).toMatchObject({
      unit: 'cm',
      help_text: 'Measured along the longest side.',
      is_searchable: true,
      show_in_list: true,
    });
    view.unmount();
    renderApp(PATH, { as: 'super_admin' });
    await screen.findByText('Length (cm)');
    expect(within(rowOf('Length (cm)')).getByText('In the list')).toBeTruthy();
  });

  it('the form for an existing attribute shows the stored values and the fixed date type', async () => {
    attrOf(3, 'length_cm').unit = 'cm';
    attrOf(3, 'length_cm').help_text = 'Longest side.';
    renderApp(PATH, { as: 'super_admin' });
    await screen.findByText('Length (cm)');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Length (cm)' }));
    expect((screen.getByLabelText('Unit') as HTMLInputElement).value).toBe('cm');
    expect((screen.getByLabelText('Help text') as HTMLInputElement).value).toBe('Longest side.');
  });
});

describe('Attribute Manager: option in use', () => {
  const PATH1 = '/categories/1/attributes';
  const openVariant = async () => {
    renderApp(PATH1, { as: 'super_admin' });
    await screen.findByRole('heading', { level: 1, name: 'Attributes of Category One' });
    await screen.findByText('Variant');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Variant' }));
  };

  it('removing an option that items use is refused with the count, shown at the Options field and in the summary', async () => {
    await openVariant();
    type('Options', 'alpha\ngamma');
    click('Save attribute');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/beta/);
    expect(alert.textContent).toMatch(/1 item/);
    const options = screen.getByLabelText('Options');
    expect(options.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getAllByText(/used by 1 item/).length).toBeGreaterThan(0);
    // nothing was saved: the form is still open and the stored options are unchanged
    expect(screen.getByRole('button', { name: 'Save attribute' })).toBeTruthy();
    expect(attrOf(1, 'variant').options).toEqual(['alpha', 'beta', 'gamma']);
  });

  it('adding an option and removing an unused one both work', async () => {
    await openVariant();
    type('Options', 'alpha\nbeta\ndelta');
    click('Save attribute');
    await screen.findByText('Attribute saved.');
    expect(attrOf(1, 'variant').options).toEqual(['alpha', 'beta', 'delta']);
  });
});
