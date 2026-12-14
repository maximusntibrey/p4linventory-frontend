import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { meByRole } from '../../mocks/data';
import { mockStore } from '../../mocks/handlers';
import { apiError, click, type, where } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';
import { fromLocalInput, toLocalInput } from './labels';

// A mutable API host, so a test can run the screen as if the API lived on another origin (FIX-1).
const apiHost = vi.hoisted(() => ({ url: undefined as string | undefined }));
vi.mock('../../config', async (orig) => ({
  ...(await orig<typeof import('../../config')>()),
  get apiUrl() {
    return apiHost.url;
  },
}));

const pick = (f: File) =>
  fireEvent.change(
    screen.getByLabelText(/^(Upload a|Replace the) picture$/, { selector: 'input' }),
    {
      target: { files: [f] },
    },
  );
const h1 = (name: string) => screen.findByRole('heading', { level: 1, name });

describe('store content access (FST5.1)', () => {
  it('Super Admin and Website Admin see the Store menu entry, by permission', async () => {
    for (const as of ['super_admin', 'website_admin'] as const) {
      const view = renderApp('/', { as });
      const links = await screen.findAllByRole('link', { name: 'Store' });
      expect(links[0].getAttribute('href')).toBe('/store');
      view.unmount();
    }
  });

  it('a Website Admin lands on Store content from Home', async () => {
    renderApp('/', { as: 'website_admin' });
    await h1('Store content');
    expect(where()).toBe('/store');
  });

  it('other roles have no menu entry and get the 403 page on both screens', async () => {
    for (const as of [
      'branch_admin',
      'warehouse_admin',
      'front_staff',
      'central_warehouse',
    ] as const) {
      for (const path of ['/store', '/store/blocks/1']) {
        const view = renderApp(path, { as });
        expect(
          await screen.findByRole('heading', { level: 1, name: '403: Not allowed' }),
        ).toBeTruthy();
        expect(screen.queryByRole('link', { name: 'Store' })).toBeNull();
        view.unmount();
      }
    }
  });

  it('FIX-4: without shop.content.manage there is no Store content link and both screens are denied', async () => {
    server.use(
      http.get('/api/v1/auth/me/', () =>
        HttpResponse.json({
          ...meByRole.super_admin,
          permissions: meByRole.super_admin.permissions.filter((p) => p !== 'shop.content.manage'),
        }),
      ),
    );
    for (const path of ['/store', '/store/blocks/1']) {
      const view = renderApp(path, { as: 'super_admin' });
      expect(
        await screen.findByRole('heading', { level: 1, name: '403: Not allowed' }),
      ).toBeTruthy();
      expect(screen.queryByRole('link', { name: /^Store( content)?$/ })).toBeNull();
      expect(screen.queryByRole('heading', { level: 2, name: 'Content' })).toBeNull();
      view.unmount();
    }
  });

  it('the server has the last word: a 403 from the list is shown, not hidden', async () => {
    server.use(
      http.get('/api/v1/cms/blocks/', () => apiError(403, 'forbidden', 'You cannot do this.')),
    );
    renderApp('/store', { as: 'super_admin' });
    expect(await screen.findByText('You cannot do this.')).toBeTruthy();
  });

  it('follows the permission and not the role name', async () => {
    server.use(
      http.get('/api/v1/auth/me/', () =>
        HttpResponse.json({
          ...meByRole.front_staff,
          permissions: [...meByRole.front_staff.permissions, 'shop.content.manage'],
        }),
      ),
    );
    renderApp('/store', { as: 'front_staff' });
    expect(await h1('Store content')).toBeTruthy();
  });
});

describe('store content list', () => {
  it('lists the blocks with kind and state in words; axe clean', async () => {
    const { container } = renderApp('/store', { as: 'super_admin' });
    await h1('Store content');
    expect(await screen.findByText('Back to school laptops')).toBeTruthy();
    const table = within(screen.getByRole('table', { name: 'Store content blocks' }));
    expect(table.getByText('Live')).toBeTruthy();
    expect(table.getByText('Scheduled')).toBeTruthy();
    expect(table.getAllByText('Draft').length).toBeGreaterThan(0);
    expect(table.getByText('Static page')).toBeTruthy();
    expect(table.getByText('/returns')).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('filters by kind and by state', async () => {
    renderApp('/store', { as: 'super_admin' });
    await screen.findByText('Back to school laptops');
    fireEvent.change(screen.getAllByLabelText('Kind')[1], { target: { value: 'page' } });
    click('Apply filters');
    await waitFor(() => expect(screen.queryByText('Back to school laptops')).toBeNull());
    expect(screen.getByText('Returns')).toBeTruthy();
    fireEvent.change(screen.getAllByLabelText('Kind')[1], { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('State'), { target: { value: 'scheduled' } });
    click('Apply filters');
    expect(await screen.findByText('Black Friday')).toBeTruthy();
    expect(screen.queryByText('Returns')).toBeNull();
  });

  it('shows an error with a retry', async () => {
    server.use(http.get('/api/v1/cms/blocks/', () => apiError(500, 'server_error', 'Broken.')));
    renderApp('/store', { as: 'super_admin' });
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeTruthy();
  });

  it('creates a draft and opens it; a page without a slug shows the server message on the field', async () => {
    renderApp('/store', { as: 'website_admin' });
    await h1('Store content');
    const form = within(screen.getByRole('form', { name: 'New block' }));
    fireEvent.change(form.getByLabelText('Kind'), { target: { value: 'page' } });
    fireEvent.click(form.getByRole('button', { name: 'Create draft' }));
    expect(await screen.findAllByText(/needs an address name/)).toBeTruthy();
    fireEvent.change(form.getByLabelText('Title'), { target: { value: 'Terms' } });
    fireEvent.change(form.getByLabelText('Slug'), { target: { value: 'terms' } });
    fireEvent.click(form.getByRole('button', { name: 'Create draft' }));
    expect(await h1('Terms')).toBeTruthy();
    expect(where()).toMatch(/^\/store\/blocks\/\d+$/);
    expect(mockStore.cms.blocks.some((b) => b.slug === 'terms')).toBe(true);
  });
});

describe('block editor', () => {
  it('shows content, picture, publishing, preview and versions; axe clean', async () => {
    const { container } = renderApp('/store/blocks/1', { as: 'super_admin' });
    await h1('Back to school laptops');
    for (const name of ['Content', 'Picture', 'Publishing', 'Preview', 'Versions'])
      expect(screen.getByRole('heading', { level: 2, name })).toBeTruthy();
    expect(screen.getByAltText('A student carrying a laptop')).toBeTruthy();
    expect(await screen.findByText(/Version 1 \(current\): Created/)).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('an unknown block is the not-found page', async () => {
    renderApp('/store/blocks/999', { as: 'super_admin' });
    expect(await h1('Page not found')).toBeTruthy();
  });

  it('saves edits with the version, a key, and shows the new version', async () => {
    const sent: { key: string | null; body: unknown }[] = [];
    server.use(
      http.patch('/api/v1/cms/blocks/:id/', async ({ request }) => {
        sent.push({
          key: request.headers.get('Idempotency-Key'),
          body: await request.clone().json(),
        });
        return undefined; // fall through to the mock
      }),
    );
    renderApp('/store/blocks/2', { as: 'super_admin' });
    await h1('Free delivery in Accra this week');
    type('Title', 'Free delivery in Kumasi');
    click('Save changes');
    expect(await screen.findByText('Saved as version 2.')).toBeTruthy();
    expect(sent[0].key).toBeTruthy();
    const body = sent[0].body as Record<string, unknown>;
    expect(body.version).toBe(1);
    expect(body.title).toBe('Free delivery in Kumasi');
    expect(await h1('Free delivery in Kumasi')).toBeTruthy();
  });

  it('shows the server message on the field for a bad link', async () => {
    renderApp('/store/blocks/2', { as: 'super_admin' });
    await h1('Free delivery in Accra this week');
    type('Link', 'javascript:alert(1)');
    click('Save changes');
    expect((await screen.findAllByText(/^Use a store path such as/)).length).toBeGreaterThan(0);
    // The message is on the field as well as in the summary.
    await waitFor(() =>
      expect(screen.getByLabelText('Link').getAttribute('aria-invalid')).toBe('true'),
    );
  });

  it('a stale version is reported and the latest can be loaded', async () => {
    renderApp('/store/blocks/2', { as: 'super_admin' });
    await h1('Free delivery in Accra this week');
    mockStore.cms.blocks[1].version = 5;
    mockStore.cms.blocks[1].title = 'Changed elsewhere';
    type('Title', 'My edit');
    click('Save changes');
    expect(await screen.findAllByText(/Someone else changed this block/)).toBeTruthy();
    click('Load the latest version');
    await waitFor(() =>
      expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Changed elsewhere'),
    );
  });

  it('a published block cannot be saved incomplete: the server answer is shown', async () => {
    renderApp('/store/blocks/1', { as: 'super_admin' });
    await h1('Back to school laptops');
    type('Title', '');
    click('Save changes');
    expect(await screen.findAllByText(/Add the missing content/)).toBeTruthy();
  });

  it('uploads a picture only with alt text, then shows it', async () => {
    renderApp('/store/blocks/2', { as: 'super_admin' });
    await h1('Free delivery in Accra this week');
    pick(new File(['x'], 'van.png', { type: 'image/png' }));
    const submit = screen.getByRole('button', { name: 'Upload picture' });
    fireEvent.click(submit);
    expect(
      await screen.findByText('Describe the picture for people who cannot see it.'),
    ).toBeTruthy();
    expect(mockStore.cms.blocks[1].image_url).toBeNull();
    type('Alt text for the new picture', 'A delivery van');
    fireEvent.click(submit);
    // The unit-test setup cannot read the upload body back, so the stored alt text is checked in the e2e spec.
    await waitFor(() => expect(mockStore.cms.blocks[1].image_url).not.toBeNull());
    expect(await screen.findByRole('img', { name: 'Picture' })).toBeTruthy();
  });

  it('refuses a wrong file type in the screen and shows the server 413', async () => {
    renderApp('/store/blocks/2', { as: 'super_admin' });
    await h1('Free delivery in Accra this week');
    pick(new File(['x'], 'a.gif', { type: 'image/gif' }));
    expect(await screen.findByText(/file type is not allowed/)).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Upload picture' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    server.use(
      http.post('/api/v1/cms/blocks/:id/image/', () =>
        apiError(413, 'file_too_large', 'This picture is over 5 MB.'),
      ),
    );
    pick(new File(['x'], 'b.png', { type: 'image/png' }));
    type('Alt text for the new picture', 'Big');
    fireEvent.click(screen.getByRole('button', { name: 'Upload picture' }));
    expect((await screen.findAllByText('This picture is over 5 MB.')).length).toBeGreaterThan(0);
  });

  it('refuses blank alt text on an existing picture, then removes the picture after a confirm', async () => {
    renderApp('/store/blocks/1', { as: 'super_admin' });
    await h1('Back to school laptops');
    type('Alt text', '');
    click('Save alt text');
    expect((await screen.findAllByText('Alt text cannot be blank.')).length).toBeGreaterThan(0);
    click('Remove picture');
    expect(await screen.findByText('Remove this picture?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(mockStore.cms.blocks[0].image_url).not.toBeNull();
  });

  it('removing the picture of a draft banner works and clears the alt text', async () => {
    mockStore.cms.blocks[0].status = 'draft';
    renderApp('/store/blocks/1', { as: 'super_admin' });
    await h1('Back to school laptops');
    click('Remove picture');
    fireEvent.click((await screen.findAllByRole('button', { name: 'Remove picture' }))[1]);
    await waitFor(() => expect(mockStore.cms.blocks[0].image_url).toBeNull());
    expect(await screen.findByText('No picture yet.')).toBeTruthy();
  });

  it('publishes now, schedules, and unpublishes; the state is in words', async () => {
    renderApp('/store/blocks/3', { as: 'super_admin' });
    await h1('Returns');
    click('Publish now');
    expect(await screen.findByText(/State: Live/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Unpublish' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Unpublish' }));
    expect(await screen.findByText(/State: Draft/)).toBeTruthy();
    type('Go live at', '2099-01-01T09:00');
    click('Schedule');
    expect(await screen.findByText(/State: Scheduled/)).toBeTruthy();
  });

  it('shows content_incomplete when the server refuses to publish', async () => {
    mockStore.cms.blocks[1].title = '';
    renderApp('/store/blocks/2', { as: 'super_admin' });
    await h1('Untitled announcement bar');
    click('Publish now');
    expect(await screen.findAllByText(/Add the missing content/)).toBeTruthy();
  });

  it('shows the end date message from the server', async () => {
    renderApp('/store/blocks/3', { as: 'super_admin' });
    await h1('Returns');
    type('Go live at', '2099-01-02T09:00');
    type('Take down at', '2099-01-01T09:00');
    click('Schedule');
    expect(await screen.findAllByText('The end must be after the start.')).toBeTruthy();
  });

  it('makes a preview link, shows it once and offers to copy it', async () => {
    renderApp('/store/blocks/3', { as: 'super_admin' });
    await h1('Returns');
    click('Make a preview link');
    const link = await screen.findByRole('link', {
      name: /\/api\/v1\/public\/preview\/mock-preview-3-/,
    });
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy();
    expect(screen.getByText('This link is shown once. Copy it now.')).toBeTruthy();
  });

  it('FIX-1: the preview link uses the configured API host, not this site', async () => {
    try {
      renderApp('/store/blocks/3', { as: 'super_admin' });
      await h1('Returns');
      apiHost.url = 'https://api.example.test'; // the page is loaded; only the preview call goes to the other host
      click('Make a preview link');
      const link = await screen.findByRole('link', { name: /mock-preview-3-/ });
      // Mock mode answers on this origin whatever the host; the shown address is built from the configured host.
      expect(link.getAttribute('href')).toMatch(
        /^https:\/\/api\.example\.test\/api\/v1\/public\/preview\/mock-preview-3-/,
      );
    } finally {
      apiHost.url = undefined;
    }
  });

  it('FIX-2: the preview token is gone from the screen after Copy', async () => {
    const write = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: write },
      configurable: true,
    });
    renderApp('/store/blocks/3', { as: 'super_admin' });
    await h1('Returns');
    click('Make a preview link');
    await screen.findByRole('link', { name: /mock-preview-3-/ });
    click('Copy link');
    await waitFor(() => expect(write).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText(/mock-preview-3-/)).toBeNull());
    expect(screen.queryByRole('link', { name: /mock-preview-3-/ })).toBeNull();
    expect(screen.getByText('Link copied. It is no longer shown.')).toBeTruthy();
  });

  it('FIX-2: the preview token can be dismissed and is gone', async () => {
    renderApp('/store/blocks/3', { as: 'super_admin' });
    await h1('Returns');
    click('Make a preview link');
    await screen.findByRole('link', { name: /mock-preview-3-/ });
    click('Hide link');
    await waitFor(() => expect(screen.queryByText(/mock-preview-3-/)).toBeNull());
  });

  it('FIX-3: alt text over 200 characters is refused in the screen and nothing is sent', async () => {
    const sent: string[] = [];
    server.use(
      http.patch('/api/v1/cms/blocks/:id/image/', () => {
        sent.push('patch');
        return undefined;
      }),
    );
    renderApp('/store/blocks/1', { as: 'super_admin' });
    await h1('Back to school laptops');
    type('Alt text', 'x'.repeat(201));
    click('Save alt text');
    expect(await screen.findByText('Alt text must be 200 characters or fewer.')).toBeTruthy();
    expect(screen.getByLabelText('Alt text').getAttribute('aria-invalid')).toBe('true');
    expect(sent).toHaveLength(0);
  });

  it('FIX-3: blank alt text is refused in the screen and nothing is sent', async () => {
    const sent: string[] = [];
    server.use(
      http.patch('/api/v1/cms/blocks/:id/image/', () => {
        sent.push('patch');
        return undefined;
      }),
    );
    renderApp('/store/blocks/1', { as: 'super_admin' });
    await h1('Back to school laptops');
    type('Alt text', '   ');
    click('Save alt text');
    expect(await screen.findByText('Alt text cannot be blank.')).toBeTruthy();
    expect(sent).toHaveLength(0);
  });

  it('rolls back to the previous version and to a named one, after a confirm', async () => {
    renderApp('/store/blocks/2', { as: 'super_admin' });
    await h1('Free delivery in Accra this week');
    type('Title', 'Second');
    click('Save changes');
    await screen.findByText('Saved as version 2.');
    type('Title', 'Third');
    click('Save changes');
    await screen.findByText('Saved as version 3.');
    click('Go back to the previous version');
    fireEvent.click(await screen.findByRole('button', { name: 'Go back' }));
    expect(await h1('Second')).toBeTruthy();
    expect(await screen.findByText(/Version 4 \(current\): Rolled back to version 2/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Go back to version 1' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Go back' }));
    expect(await h1('Free delivery in Accra this week')).toBeTruthy();
  });

  it('says so when there is no earlier version', async () => {
    renderApp('/store/blocks/2', { as: 'super_admin' });
    await h1('Free delivery in Accra this week');
    click('Go back to the previous version');
    fireEvent.click(await screen.findByRole('button', { name: 'Go back' }));
    expect(
      (await screen.findAllByText('There is no earlier version to go back to.')).length,
    ).toBeGreaterThan(0);
  });

  it('builds a collection: search, add, reorder, remove, save', async () => {
    mockStore.cms.blocks.push({
      ...structuredClone(mockStore.cms.blocks[2]),
      id: 7,
      kind: 'collection' as const,
      slug: 'deals',
      title: 'Deals',
      body: '',
    });
    renderApp('/store/blocks/7', { as: 'super_admin' });
    await h1('Deals');
    expect(screen.getByText('No items yet.')).toBeTruthy();
    type('Find an item to add', 'a');
    click('Search');
    const adds = await screen.findAllByRole('button', { name: /^Add / });
    fireEvent.click(adds[0]);
    fireEvent.click((await screen.findAllByRole('button', { name: /^Add / }))[0]);
    const list = await screen.findByRole('list', { name: 'Collection items' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(within(list).getAllByRole('button', { name: /^Move .* down$/ })[0]);
    fireEvent.click(within(list).getAllByRole('button', { name: /^Remove / })[0]);
    expect(
      within(screen.getByRole('list', { name: 'Collection items' })).getAllByRole('listitem'),
    ).toHaveLength(1);
    click('Save changes');
    expect(await screen.findByText(/Saved as version 2/)).toBeTruthy();
    expect(mockStore.cms.blocks.find((b) => b.id === 7)!.item_ids).toHaveLength(1);
  });
});

describe('time helpers', () => {
  it('round-trips a local time and treats empty as none', () => {
    expect(fromLocalInput('')).toBeNull();
    expect(toLocalInput(null)).toBe('');
    expect(toLocalInput(fromLocalInput('2030-05-06T07:08'))).toBe('2030-05-06T07:08');
  });
});
