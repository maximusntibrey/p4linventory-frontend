import { describe, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { mockStore } from '../../mocks/handlers';
import { renderApp } from '../../test/renderApp';
import { capture, click, type } from '../../test/helpers';
import { HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { isIsoDate } from '../categories/categoryApi';

/** F13.5: the item form shows each attribute's unit and help text, and offers a date field for the Date type. */
const attrs = () => mockStore.categories[0].attributes;
const withExtras = () => {
  const size = attrs().find((a) => a.internal_key === 'size_cm')!;
  Object.assign(size, { name: 'Size', unit: 'cm', help_text: 'Measured along the longest side.' });
  attrs().push({
    id: 900,
    internal_key: 'made_on',
    name: 'Made on',
    data_type: 'date',
    options: [],
    required: false,
    is_active: true,
    display_order: 99,
    help_text: 'The day it was made.',
    is_searchable: true,
    show_in_list: false,
  } as never);
};
const open = async () => {
  const view = renderApp('/items/new', { as: 'super_admin' });
  await screen.findByRole('heading', { level: 1, name: 'Add an item' });
  await screen.findByRole('option', { name: 'Category One' });
  type('Category', '1');
  await screen.findByLabelText(/Size \(cm\)/);
  return view;
};

describe('item form: unit, help text and date (F13.5)', () => {
  it('shows the unit in the label and the help text under it, linked to the field; axe clean', async () => {
    withExtras();
    const view = await open();
    const size = screen.getByLabelText('Size (cm)');
    const help = screen.getByText(/Measured along the longest side\./);
    expect(size.getAttribute('aria-describedby')).toContain(help.id);
    expect(await axe(view.container)).toHaveNoViolations();
  });

  it('an attribute without a unit or help text looks as before', async () => {
    const view = await open();
    expect(screen.getByLabelText('Size (cm)')).toBeTruthy();
    expect(screen.queryByText('Measured along the longest side.')).toBeNull();
    expect(await axe(view.container)).toHaveNoViolations();
  });

  it('a Date attribute is a date field with its help text; axe clean', async () => {
    withExtras();
    const view = await open();
    const made = screen.getByLabelText('Made on') as HTMLInputElement;
    expect(made.type).toBe('date');
    expect(screen.getByText('The day it was made.')).toBeTruthy();
    expect(await axe(view.container)).toHaveNoViolations();
  });

  it('isIsoDate accepts real calendar days only', () => {
    expect(isIsoDate('2026-12-01')).toBe(true);
    expect(isIsoDate('2024-02-29')).toBe(true);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('01/12/2026')).toBe(false);
  });

  it('a valid date is sent as an ISO date string', async () => {
    withExtras();
    await open();
    const post = capture('post', '/api/v1/items/', () => HttpResponse.json({}, { status: 400 }));
    server.use(post.handler);
    type('Name', 'Item Four');
    type('Brand', '1');
    type('Size (cm)', '5');
    fireEvent.change(screen.getByLabelText('Made on'), { target: { value: '2026-12-01' } });
    click('Save as Draft');
    await screen.findByRole('alert');
    expect(post.seen[0].body).toMatchObject({
      dynamic_attributes: { size_cm: 5, made_on: '2026-12-01' },
    });
  });
});
