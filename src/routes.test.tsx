import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { renderApp } from './test/renderApp';

describe('app shell', () => {
  it('home shows top bar, nav and heading', async () => {
    const { container } = renderApp('/', { as: 'super_admin' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy();
    expect(screen.getAllByRole('banner')[0]).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('unknown path shows 404 inside the shell with a way home', async () => {
    const { container } = renderApp('/nope', { as: 'super_admin' });
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Home' })).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('the old design-system showcase is gone (the theme and DESIGN-SYSTEM.md replace it)', () => {
  it('its address is an ordinary 404', async () => {
    renderApp('/design-system', { as: 'super_admin' });
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy();
  });
});

describe('user routes render their screens (lazy imports restored)', () => {
  it('/users/new renders the Add a user form for Super Admin', async () => {
    renderApp('/users/new', { as: 'super_admin' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Add a user' })).toBeTruthy();
  });

  it('/users/:id renders the user detail for Super Admin', async () => {
    renderApp('/users/1', { as: 'super_admin' });
    expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Page not found' })).toBeNull();
  });

  it('/users/new is forbidden without users.manage', async () => {
    renderApp('/users/new', { as: 'front_staff' });
    expect(
      await screen.findByRole('heading', { name: /not allowed|forbidden|access/i }),
    ).toBeTruthy();
  });
});
