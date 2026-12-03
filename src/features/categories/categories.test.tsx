import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { axe } from 'vitest-axe';
import { mockSession } from '../../mocks/handlers';
import { server } from '../../mocks/server';
import { apiError, capture, click, type } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';

const h1 = () => screen.findByRole('heading', { level: 1, name: 'Category Manager' });
const names = () =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[0].querySelector('strong')?.textContent);
const rowOf = (name: string) => screen.getByText(name, { selector: 'strong' }).closest('tr')!;
const disabled = (name: string) =>
  (screen.getByRole('button', { name }) as HTMLButtonElement).disabled;
const forbiddenPage = () => screen.findByRole('heading', { level: 1, name: '403: Not allowed' });
const announced = () => document.querySelector('[aria-live="polite"]')?.textContent;

/** Records the body of each reorder request, then lets the default mock answer. */
function reorderSpy() {
  const seen: unknown[] = [];
  const handler = http.post('/api/v1/categories/reorder/', async ({ request }) => {
    seen.push(await request.clone().json());
  });
  return { seen, handler };
}

describe('Category Manager', () => {
  it('lists categories with their attributes (count and names) and status in words; axe clean', async () => {
    const { container } = renderApp('/categories', { as: 'super_admin' });
    await h1();
    await screen.findByText('Category Two');
    expect(names()).toEqual(['Category One', 'Category Two', 'Category Three']);
    const firstCategory = rowOf('Category One');
    expect(
      within(firstCategory).getByText(/10 attributes: Type, Model, Part number \(MPN\) and 7 more/),
    ).toBeTruthy();
    expect(within(firstCategory).getByText('category-one')).toBeTruthy();
    expect(within(firstCategory).getByText('Active')).toBeTruthy();
    expect(screen.queryByText('Type A')).toBeNull();
    // every control has a visible text label as well as the aria-label
    expect(within(firstCategory).getByText('Edit')).toBeTruthy();
    expect(
      within(firstCategory)
        .getByRole('link', { name: 'Attributes of Category One' })
        .getAttribute('href'),
    ).toBe('/categories/1/attributes');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('Warehouse Admin can manage too', async () => {
    renderApp('/categories', { as: 'warehouse_admin' });
    await h1();
    expect(screen.getByRole('button', { name: 'Add a category' })).toBeTruthy();
  });

  it('Branch Admin and Front Staff get the 403 page, with no manage controls', async () => {
    const ba = renderApp('/categories', { as: 'branch_admin' });
    expect(await forbiddenPage()).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a category' })).toBeNull();
    ba.unmount();
    mockSession.loggedIn = false;
    renderApp('/categories', { as: 'front_staff' });
    expect(await forbiddenPage()).toBeTruthy();
  });

  it('shows the 403 page when the server refuses the list', async () => {
    server.use(http.get('/api/v1/categories/', () => apiError(403, 'permission_denied', 'No.')));
    renderApp('/categories', { as: 'super_admin' });
    expect(await forbiddenPage()).toBeTruthy();
  });

  it('checks the internal key inline, then adds a category with a key and an Idempotency-Key', async () => {
    const sent = capture('post', '/api/v1/categories/', () =>
      HttpResponse.json(
        {
          id: 9,
          internal_key: 'tablet',
          name: 'Tablet',
          is_active: true,
          display_order: 4,
          attributes: [],
        },
        { status: 201 },
      ),
    );
    server.use(sent.handler);
    renderApp('/categories', { as: 'super_admin' });
    await screen.findByText('Category Two');
    click('Add a category');
    click('Save category');
    expect(await screen.findByText('Enter an internal key.')).toBeTruthy();
    expect(screen.getByText('Enter a category name.')).toBeTruthy();
    type('Internal key', 'Bad Key');
    type('Category name', '  Tablet ');
    click('Save category');
    expect(await screen.findByText(/Use lower-case letters, digits and hyphens/)).toBeTruthy();
    expect(screen.getByLabelText('Internal key').getAttribute('aria-invalid')).toBe('true');
    expect(sent.seen).toHaveLength(0);
    type('Internal key', 'tablet');
    click('Save category');
    await screen.findByText('Category saved.');
    expect(sent.seen).toHaveLength(1);
    expect(sent.seen[0].body).toEqual({ internal_key: 'tablet', name: 'Tablet' });
    expect(sent.seen[0].key).toBeTruthy();
  });

  it('writes persist: an added category is in the list the next time it is read', async () => {
    const view = renderApp('/categories', { as: 'super_admin' });
    await screen.findByText('Category Two');
    click('Add a category');
    type('Internal key', 'monitor');
    type('Category name', 'Monitor');
    click('Save category');
    await screen.findByText('Category saved.');
    await waitFor(() =>
      expect(names()).toEqual(['Category One', 'Category Two', 'Category Three', 'Monitor']),
    );
    expect(within(rowOf('Monitor')).getByText('No attributes')).toBeTruthy();
    view.unmount();
    renderApp('/categories', { as: 'super_admin' });
    await screen.findByText('Monitor');
  });

  it('a duplicate name is a 409 shown on the name field; the form stays open', async () => {
    renderApp('/categories', { as: 'super_admin' });
    await screen.findByText('Category Two');
    click('Add a category');
    type('Internal key', 'notebook');
    type('Category name', 'category one');
    click('Save category');
    expect(
      (await screen.findAllByText('A category with this name already exists.')).length,
    ).toBeGreaterThan(0);
    expect(screen.getByLabelText('Category name').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText('Internal key').getAttribute('aria-invalid')).toBeNull();
  });

  it('a duplicate internal key is a 409 shown on the key field', async () => {
    renderApp('/categories', { as: 'super_admin' });
    await screen.findByText('Category Two');
    click('Add a category');
    type('Internal key', 'category-one');
    type('Category name', 'Notebook');
    click('Save category');
    await waitFor(() =>
      expect(screen.getByLabelText('Internal key').getAttribute('aria-invalid')).toBe('true'),
    );
    expect(
      screen.getAllByText('This key is already used by another category.').length,
    ).toBeGreaterThan(0);
  });

  it('renames a category, sending only the name; the key is shown as fixed', async () => {
    const sent = capture('patch', '/api/v1/categories/:id/', () =>
      HttpResponse.json({
        id: 3,
        internal_key: 'category-three',
        name: 'Peripheral',
        is_active: true,
        display_order: 3,
        attributes: [],
      }),
    );
    server.use(sent.handler);
    renderApp('/categories', { as: 'super_admin' });
    await screen.findByText('Category Three');
    click('Edit Category Three');
    expect(screen.queryByLabelText('Internal key')).toBeNull();
    expect(screen.getByText('category-three', { selector: 'strong' })).toBeTruthy();
    type('Category name', 'Peripheral');
    click('Save category');
    await screen.findByText('Category saved.');
    expect(sent.seen[0].body).toEqual({ name: 'Peripheral' });
    expect(sent.seen[0].key).toBeTruthy();
  });

  it('a rename that clashes with another name (409) shows on the name field', async () => {
    renderApp('/categories', { as: 'super_admin' });
    await screen.findByText('Category Three');
    click('Edit Category Three');
    type('Category name', 'category two');
    click('Save category');
    await waitFor(() =>
      expect(screen.getByLabelText('Category name').getAttribute('aria-invalid')).toBe('true'),
    );
  });

  it('a 409 that names no field is still shown on the name when renaming', async () => {
    server.use(
      http.patch('/api/v1/categories/:id/', () => apiError(409, 'conflict', 'That name is taken.')),
    );
    renderApp('/categories', { as: 'super_admin' });
    await screen.findByText('Category Three');
    click('Edit Category Three');
    type('Category name', 'Taken');
    click('Save category');
    await waitFor(() =>
      expect(screen.getByLabelText('Category name').getAttribute('aria-invalid')).toBe('true'),
    );
  });

  it('a 403 on a write shows the error and keeps the form', async () => {
    server.use(
      http.patch('/api/v1/categories/:id/', () =>
        apiError(403, 'permission_denied', 'You may not change categories.'),
      ),
    );
    renderApp('/categories', { as: 'super_admin' });
    await screen.findByText('Category Three');
    click('Edit Category Three');
    type('Category name', 'Peripheral');
    click('Save category');
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('You may not change categories.')).toBeTruthy();
    expect(screen.getByLabelText('Category name')).toBeTruthy();
  });

  it('Up sends the full id list with the row swapped; first Up and last Down are disabled; the move is announced', async () => {
    const spy = reorderSpy();
    server.use(spy.handler);
    renderApp('/categories', { as: 'super_admin' });
    await screen.findByText('Category Three');
    expect(disabled('Move Category One up')).toBe(true);
    expect(disabled('Move Category Three down')).toBe(true);
    click('Move Category Three up');
    await waitFor(() =>
      expect(names()).toEqual(['Category One', 'Category Three', 'Category Two']),
    );
    expect(spy.seen).toEqual([{ ids: [1, 3, 2] }]);
    await waitFor(() => expect(announced()).toBe('Category Three moved up to position 2 of 3.'));
  });

  it('Down sends the full id list too, and keeps focus on the buttons for the next press', async () => {
    const spy = reorderSpy();
    server.use(spy.handler);
    renderApp('/categories', { as: 'super_admin' });
    await screen.findByText('Category Three');
    const down = screen.getByRole('button', { name: 'Move Category One down' });
    down.focus();
    fireEvent.click(down);
    await waitFor(() =>
      expect(names()).toEqual(['Category Two', 'Category One', 'Category Three']),
    );
    expect(spy.seen).toEqual([{ ids: [2, 1, 3] }]);
    await waitFor(() => expect(announced()).toBe('Category One moved down to position 2 of 3.'));
    await waitFor(() => expect(document.activeElement?.getAttribute('data-move')).toBe('1-down'));
  });

  it('a failed reorder is shown, and shown again (focus returns to it) on the next failure', async () => {
    server.use(
      http.post('/api/v1/categories/reorder/', () =>
        apiError(409, 'conflict', 'The order changed. Reload and try again.'),
      ),
    );
    renderApp('/categories', { as: 'super_admin' });
    await screen.findByText('Category Three');
    const up = screen.getByRole('button', { name: 'Move Category Three up' });
    fireEvent.click(up);
    const first = await screen.findByRole('alert');
    expect(first.textContent).toContain('The order changed.');
    await waitFor(() => expect(document.activeElement).toBe(first));
    expect(announced()).toBe('');
    up.focus();
    fireEvent.click(up);
    await waitFor(() => expect(document.activeElement?.getAttribute('role')).toBe('alert'));
    expect(document.activeElement).not.toBe(first);
  });

  it('deactivates after a confirm, then the item form stops offering it; activate brings it back', async () => {
    const view = renderApp('/categories', { as: 'super_admin' });
    await screen.findByText('Category Three');
    click('Deactivate Category Three');
    click('Cancel');
    expect(within(rowOf('Category Three')).getByText('Active')).toBeTruthy();
    click('Deactivate Category Three');
    click('Yes, deactivate');
    await screen.findByText('Category Three is now deactivated.');
    expect(await within(rowOf('Category Three')).findByText('Deactivated')).toBeTruthy();
    view.unmount();

    const form = renderApp('/items/new', { as: 'super_admin' });
    await screen.findByRole('option', { name: 'Category One' });
    expect(screen.queryByRole('option', { name: 'Category Three' })).toBeNull();
    form.unmount();

    renderApp('/categories', { as: 'super_admin' });
    await screen.findByText('Category Three');
    click('Activate Category Three');
    await screen.findByText('Category Three is now active.');
  });

  it('reports a server rejection of a change', async () => {
    server.use(
      http.patch('/api/v1/categories/:id/', () =>
        apiError(409, 'conflict', 'This category is in use and cannot be changed.'),
      ),
    );
    renderApp('/categories', { as: 'super_admin' });
    await screen.findByText('Category Three');
    click('Deactivate Category Three');
    click('Yes, deactivate');
    expect(await screen.findByText(/in use and cannot be changed/)).toBeTruthy();
  });

  it('keyboard only: the controls are focusable, Enter on the name field is a form submit', async () => {
    const sent = capture('post', '/api/v1/categories/', () =>
      HttpResponse.json(
        {
          id: 9,
          internal_key: 'monitor',
          name: 'Monitor',
          is_active: true,
          display_order: 4,
          attributes: [],
        },
        { status: 201 },
      ),
    );
    server.use(sent.handler);
    renderApp('/categories', { as: 'super_admin' });
    await screen.findByText('Category Three');
    const add = screen.getByRole('button', { name: 'Add a category' });
    add.focus();
    expect(document.activeElement).toBe(add);
    fireEvent.click(add);
    const field = screen.getByLabelText('Category name');
    const form = field.closest('form')!;
    // Pressing Enter in a field submits through the form's own submit button (the browser does the
    // implicit submit; the real key press is covered in e2e/mock-categories.spec.ts).
    const submit = form.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(submit.textContent).toBe('Save category');
    type('Internal key', 'monitor');
    fireEvent.change(field, { target: { value: 'Monitor' } });
    field.focus();
    expect(document.activeElement).toBe(field);
    fireEvent.submit(form);
    await screen.findByText('Category saved.');
    expect(sent.seen).toHaveLength(1);
  });

  it('axe: no violations with the add form open, with an error showing, and at the deactivate confirm', async () => {
    const { container } = renderApp('/categories', { as: 'super_admin' });
    await screen.findByText('Category Three');
    click('Add a category');
    expect(await axe(container)).toHaveNoViolations();
    click('Save category');
    await screen.findByText('Enter an internal key.');
    expect(await axe(container)).toHaveNoViolations();
    click('Cancel');
    click('Deactivate Category Three');
    await screen.findByRole('button', { name: 'Yes, deactivate' });
    expect(await axe(container)).toHaveNoViolations();
  });
});
