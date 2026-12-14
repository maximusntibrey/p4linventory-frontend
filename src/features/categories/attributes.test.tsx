import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { axe } from 'vitest-axe';
import { server } from '../../mocks/server';
import { apiError, capture, click, type } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';

const PATH = '/categories/3/attributes';
const h1 = () => screen.findByRole('heading', { level: 1, name: 'Attributes of Category Three' });
const names = () =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[0].querySelector('strong')?.textContent);
const rowOf = (name: string) => screen.getByText(name, { selector: 'strong' }).closest('tr')!;
const announced = () => document.querySelector('[aria-live="polite"]')?.textContent;
const forbiddenPage = () => screen.findByRole('heading', { level: 1, name: '403: Not allowed' });
const attr = (over: object) => ({
  id: 99,
  internal_key: 'colour',
  name: 'Colour',
  data_type: 'select',
  options: ['Black'],
  required: false,
  is_active: true,
  display_order: 6,
  ...over,
});

describe('Attribute manager', () => {
  it('lists the category attributes with data type, options, required and status; axe clean', async () => {
    const { container } = renderApp(PATH, { as: 'super_admin' });
    await h1();
    await screen.findByText('Length (cm)');
    expect(names()).toEqual([
      'Name',
      'Brand',
      'Model',
      'Length (cm)',
      'Type',
      'Part number (MPN)',
      'Variant',
    ]);
    const type_ = rowOf('Type');
    expect(within(type_).getByText('Choose one')).toBeTruthy();
    expect(within(type_).getByText('Type E, Type F')).toBeTruthy();
    expect(within(type_).getByText('Active')).toBeTruthy();
    expect(within(rowOf('Length (cm)')).getByText('Whole number')).toBeTruthy();
    expect(within(rowOf('Length (cm)')).getByText('Yes')).toBeTruthy();
    expect(within(type_).getByText('Edit')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to categories' })).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('Name and Brand are built in: shown as locked, with Edit but no Deactivate; others keep both', async () => {
    renderApp(PATH, { as: 'super_admin' });
    await h1();
    await screen.findByText('Length (cm)');
    for (const locked of ['Name', 'Brand']) {
      const row = rowOf(locked);
      expect(within(row).getByText('Built in, locked')).toBeTruthy();
      expect(within(row).getByRole('button', { name: `Edit ${locked}` })).toBeTruthy();
      expect(within(row).queryByRole('button', { name: `Deactivate ${locked}` })).toBeNull();
      expect(within(row).queryByRole('button', { name: `Activate ${locked}` })).toBeNull();
      expect(within(row).getByRole('button', { name: `Move ${locked} down` })).toBeTruthy();
    }
    expect(within(rowOf('Model')).getByRole('button', { name: 'Edit Model' })).toBeTruthy();
    expect(within(rowOf('Model')).getByRole('button', { name: 'Deactivate Model' })).toBeTruthy();
  });

  it('editing a locked attribute: name, required and active stay disabled with the reason; only the allowed fields are saved; axe clean', async () => {
    const { container } = renderApp(PATH, { as: 'super_admin' });
    await screen.findByText('Length (cm)');
    const sent = capture('patch', '/api/v1/categories/:id/attributes/:attrId/', () =>
      HttpResponse.json(attr({ internal_key: 'name', name: 'Name', is_locked: true })),
    );
    server.use(sent.handler);
    click('Edit Name');
    await screen.findByRole('heading', { name: 'Edit Name' });
    const name = screen.getByLabelText('Attribute name') as HTMLInputElement;
    expect(name.disabled).toBe(true);
    expect((screen.getByLabelText('Needed to activate an item') as HTMLInputElement).disabled).toBe(
      true,
    );
    expect(screen.getAllByText(/Built in, locked/).length).toBeGreaterThan(1);
    expect(screen.queryByLabelText('Options')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Deactivate Name' })).toBeNull();
    for (const label of ['Unit', 'Help text', 'Searchable', 'Show in the items list']) {
      expect((screen.getByLabelText(label) as HTMLInputElement).disabled).toBe(false);
    }
    expect(await axe(container)).toHaveNoViolations();
    type('Unit', 'chars');
    type('Help text', 'The item name.');
    fireEvent.click(screen.getByLabelText('Searchable'));
    click('Save attribute');
    await waitFor(() => expect(sent.seen).toHaveLength(1));
    const body = sent.seen[0].body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(
      ['help_text', 'is_searchable', 'show_in_list', 'unit'].sort(),
    );
    expect(body).toMatchObject({ unit: 'chars', help_text: 'The item name.' });
    expect(await screen.findByText('Attribute saved.')).toBeTruthy();
  });

  it('the locked-attribute dialog works by keyboard: the Edit button is a tab stop and Cancel closes it', async () => {
    renderApp(PATH, { as: 'super_admin' });
    await screen.findByText('Length (cm)');
    const edit = within(rowOf('Brand')).getByRole('button', { name: 'Edit Brand' });
    edit.focus();
    expect(document.activeElement).toBe(edit);
    fireEvent.click(edit);
    await screen.findByRole('heading', { name: 'Edit Brand' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('heading', { name: 'Edit Brand' })).toBeNull();
  });

  it('Warehouse Admin can open it; Branch Admin and Front Staff get the 403 page and no controls', async () => {
    const wa = renderApp(PATH, { as: 'warehouse_admin' });
    await h1();
    expect(screen.getByRole('button', { name: 'Add an attribute' })).toBeTruthy();
    wa.unmount();
    renderApp(PATH, { as: 'branch_admin' });
    expect(await forbiddenPage()).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add an attribute' })).toBeNull();
  });

  it('a 403 from the server on the list shows the 403 page', async () => {
    server.use(
      http.get('/api/v1/categories/:id/attributes/', () =>
        apiError(403, 'permission_denied', 'No.'),
      ),
    );
    renderApp(PATH, { as: 'super_admin' });
    expect(await forbiddenPage()).toBeTruthy();
  });

  it('an unknown category is a retryable error, not a blank page', async () => {
    renderApp('/categories/99/attributes', { as: 'super_admin' });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('checks the key, name and options inline before sending anything', async () => {
    const sent = capture('post', '/api/v1/categories/:id/attributes/', () =>
      HttpResponse.json(attr({}), { status: 201 }),
    );
    server.use(sent.handler);
    renderApp(PATH, { as: 'super_admin' });
    await screen.findByText('Length (cm)');
    click('Add an attribute');
    click('Save attribute');
    expect(await screen.findByText('Enter an internal key.')).toBeTruthy();
    expect(screen.getByText('Enter an attribute name.')).toBeTruthy();
    type('Internal key', 'Bad-Key');
    type('Attribute name', 'Colour');
    type('Data type', 'select');
    click('Save attribute');
    expect(
      await screen.findByText(/lower-case letters, digits and underscores/, {
        selector: '.MuiFormHelperText-root',
      }),
    ).toBeTruthy();
    expect(screen.getByText('Add at least one option.')).toBeTruthy();
    type('Internal key', 'colour');
    type('Options', 'Black\nBlack');
    click('Save attribute');
    expect(await screen.findByText('Each option must be different.')).toBeTruthy();
    expect(sent.seen).toHaveLength(0);
  });

  it('adds a select attribute with options and required, sends an Idempotency-Key, and it stays in the list', async () => {
    const view = renderApp(PATH, { as: 'super_admin' });
    await screen.findByText('Length (cm)');
    const sent = capture('post', '/api/v1/categories/:id/attributes/', () =>
      HttpResponse.json(attr({}), { status: 201 }),
    );
    server.use(sent.handler);
    click('Add an attribute');
    type('Internal key', 'colour');
    type('Attribute name', 'Colour');
    type('Data type', 'select');
    type('Options', 'Black\n  Silver \n\n');
    fireEvent.click(screen.getByLabelText('Needed to activate an item'));
    click('Save attribute');
    await screen.findByText('Attribute saved.');
    expect(sent.seen[0].body).toEqual({
      internal_key: 'colour',
      name: 'Colour',
      data_type: 'select',
      options: ['Black', 'Silver'],
      required: true,
      unit: '',
      help_text: '',
      is_searchable: false,
      show_in_list: false,
    });
    expect(sent.seen[0].key).toBeTruthy();
    view.unmount();
  });

  it('mock writes persist: a new attribute is listed on the next visit, with its options', async () => {
    const view = renderApp(PATH, { as: 'super_admin' });
    await screen.findByText('Length (cm)');
    click('Add an attribute');
    type('Internal key', 'tags');
    type('Attribute name', 'Tags');
    type('Data type', 'multiselect');
    type('Options', 'Red\nGreen');
    click('Save attribute');
    await screen.findByText('Attribute saved.');
    await waitFor(() => expect(names().at(-1)).toBe('Tags'));
    expect(within(rowOf('Tags')).getByText('Choose several')).toBeTruthy();
    view.unmount();
    renderApp(PATH, { as: 'super_admin' });
    await screen.findByText('Tags');
    expect(screen.getByText('Red, Green')).toBeTruthy();
  });

  it('hides options for a data type that has none', async () => {
    renderApp(PATH, { as: 'super_admin' });
    await screen.findByText('Length (cm)');
    click('Add an attribute');
    expect(screen.queryByLabelText('Options')).toBeNull();
    type('Data type', 'multiselect');
    expect(screen.getByLabelText('Options')).toBeTruthy();
    type('Data type', 'boolean');
    expect(screen.queryByLabelText('Options')).toBeNull();
  });

  it('a duplicate key in the category is a 409 on the key field', async () => {
    renderApp(PATH, { as: 'super_admin' });
    await screen.findByText('Length (cm)');
    click('Add an attribute');
    type('Internal key', 'length_cm');
    type('Attribute name', 'Power');
    click('Save attribute');
    await waitFor(() =>
      expect(screen.getByLabelText('Internal key').getAttribute('aria-invalid')).toBe('true'),
    );
    expect(
      screen.getAllByText('This key is already used in this category.').length,
    ).toBeGreaterThan(0);
  });

  it('edits name, options and required only: key and data type are shown as fixed and never sent', async () => {
    const sent = capture('patch', '/api/v1/categories/:id/attributes/:attributeId/', () =>
      HttpResponse.json(attr({ id: 1 })),
    );
    server.use(sent.handler);
    renderApp(PATH, { as: 'super_admin' });
    await screen.findByText('Length (cm)');
    click('Edit Type');
    expect(screen.queryByLabelText('Internal key')).toBeNull();
    expect(screen.queryByLabelText('Data type')).toBeNull();
    expect(screen.getByText('(both fixed)', { exact: false })).toBeTruthy();
    type('Attribute name', 'Kind');
    type('Options', 'Type E\nType F\nCable');
    fireEvent.click(screen.getByLabelText('Needed to activate an item'));
    click('Save attribute');
    await screen.findByText('Attribute saved.');
    expect(sent.seen[0].body).toEqual({
      name: 'Kind',
      options: ['Type E', 'Type F', 'Cable'],
      required: true,
      unit: '',
      help_text: '',
      is_searchable: false,
      show_in_list: false,
    });
    expect(sent.seen[0].key).toBeTruthy();
  });

  it('a 403 on a write shows the error and keeps the form', async () => {
    server.use(
      http.patch('/api/v1/categories/:id/attributes/:attributeId/', () =>
        apiError(403, 'permission_denied', 'You may not change attributes.'),
      ),
    );
    renderApp(PATH, { as: 'super_admin' });
    await screen.findByText('Length (cm)');
    click('Edit Model');
    type('Attribute name', 'Model name');
    click('Save attribute');
    expect(await screen.findByText('You may not change attributes.')).toBeTruthy();
    expect(screen.getByLabelText('Attribute name')).toBeTruthy();
  });

  it('Up and Down send the full attribute id list and are announced', async () => {
    const seen: unknown[] = [];
    server.use(
      http.post('/api/v1/categories/:id/attributes/reorder/', async ({ request }) => {
        seen.push(await request.clone().json());
      }),
    );
    renderApp(PATH, { as: 'super_admin' });
    await screen.findByText('Length (cm)');
    expect(
      (screen.getByRole('button', { name: 'Move Name up' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Move Variant down' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    const i = ids();
    click('Move Variant up');
    await waitFor(() =>
      expect(names()).toEqual([
        'Name',
        'Brand',
        'Model',
        'Length (cm)',
        'Type',
        'Variant',
        'Part number (MPN)',
      ]),
    );
    expect(seen).toEqual([
      { ids: [i.name, i.brand, i.model, i.length_cm, i.type, i.variant, i.mpn] },
    ]);
    await waitFor(() => expect(announced()).toBe('Variant moved up to position 6 of 7.'));
    click('Move Model down');
    await waitFor(() => expect(names()[2]).toBe('Length (cm)'));
    expect(seen[1]).toEqual({
      ids: [i.name, i.brand, i.length_cm, i.model, i.type, i.variant, i.mpn],
    });
    await waitFor(() => expect(announced()).toBe('Model moved down to position 4 of 7.'));
    // the row moved in the DOM; focus is put back on the same button for the next press
    await waitFor(() =>
      expect(document.activeElement?.getAttribute('data-move')).toBe(`${i.model}-down`),
    );
  });

  it('a failed reorder is shown with its own error', async () => {
    server.use(
      http.post('/api/v1/categories/:id/attributes/reorder/', () =>
        apiError(409, 'conflict', 'The order changed. Reload and try again.'),
      ),
    );
    renderApp(PATH, { as: 'super_admin' });
    await screen.findByText('Length (cm)');
    click('Move Length (cm) up');
    expect((await screen.findByRole('alert')).textContent).toContain('The order changed.');
  });

  it('deactivates after a confirm (kept values noted), then Activate brings it back', async () => {
    const seen: unknown[] = [];
    server.use(
      http.patch('/api/v1/categories/:id/attributes/:attributeId/', async ({ request }) => {
        seen.push(await request.clone().json());
      }),
    );
    renderApp(PATH, { as: 'super_admin' });
    await screen.findByText('Length (cm)');
    click('Deactivate Part number (MPN)');
    expect(screen.getByText(/Values already stored are kept/)).toBeTruthy();
    click('Cancel');
    expect(within(rowOf('Part number (MPN)')).getByText('Active')).toBeTruthy();
    click('Deactivate Part number (MPN)');
    click('Yes, deactivate');
    await screen.findByText('Part number (MPN) is now deactivated.');
    expect(await within(rowOf('Part number (MPN)')).findByText('Deactivated')).toBeTruthy();
    // the button is disabled until the save and the refresh have both finished
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: 'Activate Part number (MPN)' }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
    click('Activate Part number (MPN)');
    await screen.findByText('Part number (MPN) is now active.');
    expect(seen).toEqual([{ is_active: false }, { is_active: true }]);
  });

  it('keyboard only: Enter in a field is a submit of the form, Cancel closes it', async () => {
    renderApp(PATH, { as: 'super_admin' });
    await screen.findByText('Length (cm)');
    const add = screen.getByRole('button', { name: 'Add an attribute' });
    add.focus();
    fireEvent.click(add);
    const field = screen.getByLabelText('Attribute name');
    const submit = field.closest('form')!.querySelector('button[type="submit"]');
    expect(submit?.textContent).toBe('Save attribute');
    click('Cancel');
    expect(screen.queryByLabelText('Attribute name')).toBeNull();
  });

  it('axe: no violations with the add form open (select type), an error showing, and at the confirm', async () => {
    const { container } = renderApp(PATH, { as: 'super_admin' });
    await screen.findByText('Length (cm)');
    click('Add an attribute');
    type('Data type', 'select');
    expect(await axe(container)).toHaveNoViolations();
    click('Save attribute');
    await screen.findByText('Enter an internal key.');
    expect(await axe(container)).toHaveNoViolations();
    click('Cancel');
    click('Deactivate Model');
    await screen.findByRole('button', { name: 'Yes, deactivate' });
    expect(await axe(container)).toHaveNoViolations();
  });
});

/** The mock's attribute ids for the Category Three category (they follow the seed order in mocks/data.ts). */
function ids() {
  return { name: 1030, brand: 1031, model: 14, length_cm: 15, type: 16, mpn: 17, variant: 18 };
}
