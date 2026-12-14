import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import Box from '@mui/material/Box';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Copy,
  ImageUp,
  Link as LinkIcon,
  Save,
  Trash2,
} from 'components/icons';
import { api, ApiError } from '../../api';
import { newIdempotencyKey } from '../../api/client';
import { apiUrl } from '../../config';
import { ApiProblem } from '../../components/ApiProblem';
import { ConfirmPanel } from '../../components/ConfirmPanel';
import { ItemPicker } from '../../components/ItemPicker';
import type { Candidate } from '../../components/ItemPicker';
import { QueryGate } from '../../components/QueryGate';
import { Button, Card, LinkButton, PageHeader, StatusBadge, TextField } from '../../components/ui';
import { NotFound } from '../../pages/NotFound';
import { rowsOf } from '../../api/page';
import { cmsListKey } from './StoreContentPage';
import {
  fromLocalInput,
  kindWords,
  liveTone,
  liveWords,
  STORE_PATH,
  toLocalInput,
  whenWords,
} from './labels';
import type { CmsBlock } from './labels';

const types = ['image/jpeg', 'image/png', 'image/webp'];
const maxBytes = 5 * 1024 * 1024;
/** alt_text maxLength in the contract. */
const maxAlt = 200;
const blockKey = (id: number) => ['store', 'block', id] as const;
const revisionsKey = (id: number) => ['store', 'block', id, 'revisions'] as const;

const sectionHeading = { m: 0, typography: 'h4' } as const;

/** One content block: its text, picture, schedule, preview link and versions. What the API refuses is shown as it says it. */
export function BlockEditor() {
  const id = Number(useParams().id);
  const query = useQuery({
    enabled: Number.isInteger(id) && id > 0,
    queryKey: blockKey(id),
    queryFn: () => api('get', '/api/v1/cms/blocks/{id}/', { path: { id } }),
  });
  if (!Number.isInteger(id) || id <= 0) return <NotFound />;
  if (query.error instanceof ApiError && query.error.kind === 'not_found') return <NotFound />;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <QueryGate query={query}>{(block) => <Editor key={block.id} block={block} />}</QueryGate>
    </Box>
  );
}

/** Puts the API's answer in the cache at once; the list and the version list refresh in the background. */
function useBlockCache(id: number) {
  const qc = useQueryClient();
  return (made: CmsBlock) => {
    qc.setQueryData(blockKey(id), made);
    void qc.invalidateQueries({ queryKey: cmsListKey });
    void qc.invalidateQueries({ queryKey: revisionsKey(id) });
  };
}

function Editor({ block }: { block: CmsBlock }) {
  const title = block.title || `Untitled ${kindWords[block.kind].toLowerCase()}`;
  return (
    <>
      <PageHeader
        title={title}
        subtitle={`${kindWords[block.kind]}, version ${block.version}`}
        actions={
          <LinkButton to={STORE_PATH} variant="secondary" icon={ArrowLeft}>
            All store content
          </LinkButton>
        }
      />
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
        <StatusBadge
          tone={liveTone[block.live_state]}
          variant={liveTone[block.live_state] === 'neutral' ? 'outline' : 'soft'}
        >
          {liveWords[block.live_state]}
        </StatusBadge>
        <Box component="span" sx={{ color: 'text.secondary' }}>
          {block.status === 'published' ? 'Published' : 'Not published'}
        </Box>
      </Box>
      <ContentForm block={block} />
      <PictureCard block={block} />
      <PublishCard block={block} />
      <PreviewCard block={block} />
      <VersionsCard block={block} />
    </>
  );
}

type Draft = {
  slug: string;
  title: string;
  subtitle: string;
  body: string;
  link_url: string;
  button_label: string;
  seo_title: string;
  seo_description: string;
  position: string;
  item_ids: number[];
};
const draftOf = (b: CmsBlock): Draft => ({
  slug: b.slug,
  title: b.title,
  subtitle: b.subtitle,
  body: b.body,
  link_url: b.link_url,
  button_label: b.button_label,
  seo_title: b.seo_title,
  seo_description: b.seo_description,
  position: String(b.position),
  item_ids: [...b.item_ids],
});

function ContentForm({ block }: { block: CmsBlock }) {
  const done = useBlockCache(block.id);
  const [draft, setDraft] = useState<Draft>(() => draftOf(block));
  const [names, setNames] = useState<Record<number, string>>({});
  const [saved, setSaved] = useState(false);
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => {
    setSaved(false);
    setDraft((d) => ({ ...d, [k]: e.target.value }));
  };
  const save = useMutation({
    mutationFn: () =>
      api('patch', '/api/v1/cms/blocks/{id}/', {
        path: { id: block.id },
        body: {
          version: block.version,
          slug: draft.slug.trim(),
          title: draft.title,
          subtitle: draft.subtitle,
          body: draft.body,
          link_url: draft.link_url.trim(),
          button_label: draft.button_label,
          seo_title: draft.seo_title,
          seo_description: draft.seo_description,
          ...(draft.position.trim() !== '' && { position: Number(draft.position) }),
          ...(block.kind === 'collection' && { item_ids: draft.item_ids }),
        },
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: (made) => {
      setSaved(true);
      done(made);
    },
  });
  const server = save.error instanceof ApiError ? save.error : undefined;
  const stale = server?.code === 'version_conflict';
  const reload = async () => {
    const fresh = await api('get', '/api/v1/cms/blocks/{id}/', { path: { id: block.id } });
    setDraft(draftOf(fresh));
    setSaved(false);
    save.reset();
    done(fresh);
  };
  const find = async (q: string): Promise<Candidate[]> =>
    rowsOf(await api('get', '/api/v1/items/', { query: { q: q || undefined, page_size: 20 } })).map(
      (i) => ({ item_id: i.id, sku: i.sku, name: i.name }),
    );
  const move = (i: number, by: number) =>
    setDraft((d) => {
      const ids = [...d.item_ids];
      [ids[i], ids[i + by]] = [ids[i + by], ids[i]];
      return { ...d, item_ids: ids };
    });
  return (
    <Card>
      <Box
        component="form"
        aria-label="Content"
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate();
        }}
        sx={{ display: 'grid', gap: 1.5 }}
      >
        <Box component="h2" sx={sectionHeading}>
          Content
        </Box>
        <TextField
          label="Title"
          value={draft.title}
          onChange={set('title')}
          error={server?.fieldError('title')}
        />
        <TextField
          label="Subtitle"
          value={draft.subtitle}
          onChange={set('subtitle')}
          error={server?.fieldError('subtitle')}
        />
        <TextField
          label="Text"
          hint="Plain text. The website shows it exactly as typed."
          multiline
          value={draft.body}
          onChange={set('body')}
          error={server?.fieldError('body')}
        />
        <TextField
          label="Link"
          hint="A store path such as /laptops, or an https address."
          value={draft.link_url}
          onChange={set('link_url')}
          error={server?.fieldError('link_url')}
        />
        <TextField
          label="Button label"
          value={draft.button_label}
          onChange={set('button_label')}
          error={server?.fieldError('button_label')}
        />
        <TextField
          label="Slug"
          hint="The address name of a page or collection."
          value={draft.slug}
          onChange={set('slug')}
          error={server?.fieldError('slug')}
        />
        <TextField
          label="Position"
          hint="Lower numbers come first."
          inputMode="numeric"
          value={draft.position}
          onChange={set('position')}
          error={server?.fieldError('position')}
        />
        <TextField
          label="Search title (SEO)"
          value={draft.seo_title}
          onChange={set('seo_title')}
          error={server?.fieldError('seo_title')}
        />
        <TextField
          label="Search description (SEO)"
          value={draft.seo_description}
          onChange={set('seo_description')}
          error={server?.fieldError('seo_description')}
        />
        {block.kind === 'collection' && (
          <Box sx={{ display: 'grid', gap: 1.5 }}>
            <Box component="h3" sx={{ m: 0, typography: 'subtitle1' }}>
              Items in this collection
            </Box>
            <ItemPicker
              label="Find an item to add"
              queryKey={['store', 'find-item']}
              find={find}
              added={draft.item_ids}
              onAdd={(c) => {
                setSaved(false);
                setNames((n) => ({ ...n, [c.item_id]: c.name }));
                setDraft((d) => ({ ...d, item_ids: [...d.item_ids, c.item_id] }));
              }}
            />
            {draft.item_ids.length === 0 ? (
              <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
                No items yet.
              </Box>
            ) : (
              <Box
                component="ol"
                aria-label="Collection items"
                sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gap: 1 }}
              >
                {draft.item_ids.map((n, i) => {
                  const label = names[n] ?? `Item number ${n}`;
                  return (
                    <Box
                      component="li"
                      key={n}
                      sx={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 1,
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        border: 1,
                        borderColor: 'divider',
                        borderRadius: 1,
                        p: 1,
                      }}
                    >
                      <Box
                        component="span"
                        sx={{ overflowWrap: 'anywhere' }}
                      >{`${i + 1}. ${label}`}</Box>
                      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                        <Button
                          variant="secondary"
                          icon={ArrowUp}
                          disabled={i === 0}
                          aria-label={`Move ${label} up`}
                          onClick={() => move(i, -1)}
                        >
                          Up
                        </Button>
                        <Button
                          variant="secondary"
                          icon={ArrowDown}
                          disabled={i === draft.item_ids.length - 1}
                          aria-label={`Move ${label} down`}
                          onClick={() => move(i, 1)}
                        >
                          Down
                        </Button>
                        <Button
                          variant="secondary"
                          icon={Trash2}
                          aria-label={`Remove ${label}`}
                          onClick={() => {
                            setSaved(false);
                            setDraft((d) => ({
                              ...d,
                              item_ids: d.item_ids.filter((x) => x !== n),
                            }));
                          }}
                        >
                          Remove
                        </Button>
                      </Box>
                    </Box>
                  );
                })}
              </Box>
            )}
            {server?.fieldError('item_ids') && (
              <Box role="alert" sx={{ typography: 'subtitle1', color: 'error.main' }}>
                {server.fieldError('item_ids')}
              </Box>
            )}
          </Box>
        )}
        <ApiProblem error={save.error} at={save.submittedAt} />
        {stale && (
          <Box>
            <Button variant="secondary" onClick={() => void reload()}>
              Load the latest version
            </Button>
          </Box>
        )}
        {saved && (
          <Box role="status" sx={{ typography: 'subtitle1', color: 'success.dark' }}>
            Saved as version {block.version}.
          </Box>
        )}
        <Box>
          <Button type="submit" icon={Save} loading={save.isPending}>
            Save changes
          </Button>
        </Box>
      </Box>
    </Card>
  );
}

function PictureCard({ block }: { block: CmsBlock }) {
  const done = useBlockCache(block.id);
  const fileId = useId();
  const [file, setFile] = useState<File>();
  const [fileProblem, setFileProblem] = useState<string>();
  const [alt, setAlt] = useState('');
  const [altEdit, setAltEdit] = useState(block.alt_text);
  const [round, setRound] = useState(0);
  const [tried, setTried] = useState(false);
  const [removing, setRemoving] = useState(false);
  const upload = useMutation({
    mutationFn: ({ f, text }: { f: File; text: string }) => {
      const body = new FormData();
      body.append('image', f);
      body.append('alt_text', text);
      return api('post', '/api/v1/cms/blocks/{id}/image/', {
        path: { id: block.id },
        body,
        idempotencyKey: newIdempotencyKey(),
      });
    },
    onSuccess: (made) => {
      setFile(undefined);
      setAlt('');
      setTried(false);
      setRound((n) => n + 1);
      setAltEdit(made.alt_text);
      done(made);
    },
  });
  const [altProblemEdit, setAltProblemEdit] = useState<string>();
  const changeAlt = useMutation({
    mutationFn: () =>
      api('patch', '/api/v1/cms/blocks/{id}/image/', {
        path: { id: block.id },
        body: { alt_text: altEdit.trim() },
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: done,
  });
  const remove = useMutation({
    mutationFn: () =>
      api('delete', '/api/v1/cms/blocks/{id}/image/', {
        path: { id: block.id },
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: (made) => {
      setRemoving(false);
      setAltEdit('');
      done(made);
    },
  });
  const choose = (f: File | undefined) => {
    upload.reset();
    setFile(undefined);
    setFileProblem(undefined);
    if (!f) return;
    if (!types.includes(f.type))
      setFileProblem('This file type is not allowed. Use a JPEG, PNG or WebP picture.');
    else if (f.size > maxBytes) setFileProblem('This picture is over 5 MB.');
    else setFile(f);
  };
  const serverUp = upload.error instanceof ApiError ? upload.error : undefined;
  const altProblem =
    tried && !alt.trim()
      ? 'Describe the picture for people who cannot see it.'
      : tried && alt.trim().length > maxAlt
        ? `Alt text must be ${maxAlt} characters or fewer.`
        : serverUp?.fieldError('alt_text');
  const busy = upload.isPending || changeAlt.isPending || remove.isPending;
  return (
    <Card>
      <Box component="h2" sx={sectionHeading}>
        Picture
      </Box>
      {block.image_url ? (
        <Box sx={{ display: 'grid', gap: 1.5 }}>
          <Box
            component="img"
            src={block.image_url}
            alt={block.alt_text}
            sx={{ maxWidth: '100%', maxHeight: 220, objectFit: 'contain', justifySelf: 'start' }}
          />
          <Box
            component="form"
            noValidate
            aria-label="Change alt text"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              const text = altEdit.trim();
              if (!text) setAltProblemEdit('Alt text cannot be blank.');
              else if (text.length > maxAlt)
                setAltProblemEdit(`Alt text must be ${maxAlt} characters or fewer.`);
              else {
                setAltProblemEdit(undefined);
                changeAlt.mutate();
              }
            }}
            sx={{ display: 'grid', gap: 1 }}
          >
            <TextField
              label="Alt text"
              hint="Describes the picture for people who cannot see it."
              value={altEdit}
              onChange={(e) => {
                setAltProblemEdit(undefined);
                setAltEdit(e.target.value);
              }}
              error={
                altProblemEdit ??
                (changeAlt.error instanceof ApiError
                  ? changeAlt.error.fieldError('alt_text')
                  : undefined)
              }
            />
            <ApiProblem error={changeAlt.error} at={changeAlt.submittedAt} />
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
              <Button
                type="submit"
                variant="secondary"
                icon={Save}
                disabled={busy}
                loading={changeAlt.isPending}
              >
                Save alt text
              </Button>
              <Button
                variant="secondary"
                icon={Trash2}
                disabled={busy}
                onClick={() => setRemoving(true)}
              >
                Remove picture
              </Button>
            </Box>
          </Box>
          {removing && (
            <ConfirmPanel
              title="Remove this picture?"
              confirmLabel="Remove picture"
              pending={remove.isPending}
              onConfirm={() => remove.mutate()}
              onCancel={() => {
                setRemoving(false);
                remove.reset();
              }}
            >
              The picture and its alt text are cleared. The old version stays in the version list.
            </ConfirmPanel>
          )}
          <ApiProblem error={remove.error} at={remove.submittedAt} />
        </Box>
      ) : (
        <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
          No picture yet.
        </Box>
      )}
      <Box
        component="form"
        noValidate
        aria-label="Picture upload"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          setTried(true);
          if (file && alt.trim() && alt.trim().length <= maxAlt)
            upload.mutate({ f: file, text: alt.trim() });
        }}
        sx={{ display: 'grid', gap: 1 }}
      >
        <Box component="label" htmlFor={fileId} sx={{ typography: 'subtitle1' }}>
          {block.image_url ? 'Replace the picture' : 'Upload a picture'}
        </Box>
        <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
          JPEG, PNG or WebP, up to 5 MB.
        </Box>
        <Box
          component="input"
          key={round}
          id={fileId}
          type="file"
          accept={types.join(',')}
          aria-invalid={fileProblem || serverUp?.fieldError('image') ? true : undefined}
          sx={{ minHeight: 44 }}
          onChange={(e) => choose(e.target.files?.[0])}
        />
        {(fileProblem ?? serverUp?.fieldError('image')) && (
          <Box role="alert" sx={{ typography: 'subtitle1', color: 'error.main' }}>
            {fileProblem ?? serverUp?.fieldError('image')}
          </Box>
        )}
        <TextField
          label="Alt text for the new picture"
          hint="Required. Describes the picture for people who cannot see it."
          value={alt}
          onChange={(e) => setAlt(e.target.value)}
          error={altProblem}
        />
        <ApiProblem error={upload.error} at={upload.submittedAt} />
        <Box>
          <Button type="submit" icon={ImageUp} disabled={!file || busy} loading={upload.isPending}>
            {upload.isPending ? 'Uploading…' : 'Upload picture'}
          </Button>
        </Box>
      </Box>
    </Card>
  );
}

function PublishCard({ block }: { block: CmsBlock }) {
  const done = useBlockCache(block.id);
  const [from, setFrom] = useState(toLocalInput(block.starts_at));
  const [until, setUntil] = useState(toLocalInput(block.ends_at));
  const publish = useMutation({
    mutationFn: () =>
      api('post', '/api/v1/cms/blocks/{id}/publish/', {
        path: { id: block.id },
        body: { starts_at: fromLocalInput(from), ends_at: fromLocalInput(until) },
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: done,
  });
  const unpublish = useMutation({
    mutationFn: () =>
      api('post', '/api/v1/cms/blocks/{id}/unpublish/', {
        path: { id: block.id },
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: done,
  });
  const server = publish.error instanceof ApiError ? publish.error : undefined;
  const busy = publish.isPending || unpublish.isPending;
  return (
    <Card>
      <Box component="h2" sx={sectionHeading}>
        Publishing
      </Box>
      <Box component="p" sx={{ m: 0 }}>
        {`State: ${liveWords[block.live_state]}. From: ${whenWords(block.starts_at)}. Until: ${whenWords(block.ends_at)}.`}
      </Box>
      <Box
        component="form"
        noValidate
        aria-label="Publish or schedule"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          publish.mutate();
        }}
        sx={{ display: 'grid', gap: 1.5 }}
      >
        <TextField
          label="Go live at"
          hint="Leave empty to go live now."
          type="datetime-local"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          error={server?.fieldError('starts_at')}
        />
        <TextField
          label="Take down at"
          hint="Leave empty to stay up until you unpublish."
          type="datetime-local"
          value={until}
          onChange={(e) => setUntil(e.target.value)}
          error={server?.fieldError('ends_at')}
        />
        <ApiProblem
          error={publish.error ?? unpublish.error}
          at={publish.submittedAt || unpublish.submittedAt}
        />
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <Button type="submit" icon={Check} disabled={busy} loading={publish.isPending}>
            {from ? 'Schedule' : 'Publish now'}
          </Button>
          {block.status === 'published' && (
            <Button
              variant="secondary"
              disabled={busy}
              loading={unpublish.isPending}
              onClick={() => unpublish.mutate()}
            >
              Unpublish
            </Button>
          )}
        </Box>
      </Box>
    </Card>
  );
}

function PreviewCard({ block }: { block: CmsBlock }) {
  const [copied, setCopied] = useState(false);
  const make = useMutation({
    mutationFn: () =>
      api('post', '/api/v1/cms/blocks/{id}/preview-link/', {
        path: { id: block.id },
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: () => setCopied(false),
  });
  // "Shown once": the token leaves the mutation result after Copy or Hide, and with the card on unmount.
  const forget = () => make.reset();
  // The same API host the client calls (VITE_API_URL), else this site (the Vite proxy).
  const link = make.data
    ? `${apiUrl ?? globalThis.location.origin}/api/v1/public/preview/${make.data.token}/`
    : undefined;
  return (
    <Card>
      <Box component="h2" sx={sectionHeading}>
        Preview
      </Box>
      <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
        A secret link that shows this block as it is now, even as a draft. It works for 24 hours and
        a new link replaces the old one.
      </Box>
      <ApiProblem error={make.error} at={make.submittedAt} />
      {link && make.data && (
        <Box sx={{ display: 'grid', gap: 1 }}>
          <Box component="p" sx={{ m: 0 }}>
            This link is shown once. Copy it now.
          </Box>
          <Box
            component="a"
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            sx={{
              overflowWrap: 'anywhere',
              minHeight: 44,
              display: 'inline-flex',
              alignItems: 'center',
            }}
          >
            {link}
          </Box>
          <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
            {`Expires ${whenWords(make.data.expires_at)}.`}
          </Box>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            <Button
              variant="secondary"
              icon={Copy}
              onClick={() => {
                void navigator.clipboard?.writeText(link).then(() => {
                  forget();
                  setCopied(true);
                });
              }}
            >
              Copy link
            </Button>
            <Button variant="secondary" onClick={forget}>
              Hide link
            </Button>
          </Box>
        </Box>
      )}
      {copied && !make.data && (
        <Box role="status" sx={{ color: 'success.dark' }}>
          Link copied. It is no longer shown.
        </Box>
      )}
      <Box>
        <Button
          variant="secondary"
          icon={LinkIcon}
          loading={make.isPending}
          onClick={() => {
            setCopied(false);
            make.mutate();
          }}
        >
          {make.data ? 'Make a new preview link' : 'Make a preview link'}
        </Button>
      </Box>
    </Card>
  );
}

function VersionsCard({ block }: { block: CmsBlock }) {
  const done = useBlockCache(block.id);
  const [asking, setAsking] = useState<number | 'previous' | null>(null);
  const list = useQuery({
    queryKey: revisionsKey(block.id),
    queryFn: () =>
      api('get', '/api/v1/cms/blocks/{id}/revisions/', {
        path: { id: block.id },
        query: { page_size: 50 },
      }),
  });
  const rollback = useMutation({
    mutationFn: (version: number | 'previous') =>
      api('post', '/api/v1/cms/blocks/{id}/rollback/', {
        path: { id: block.id },
        body: version === 'previous' ? {} : { version },
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: (made) => {
      setAsking(null);
      done(made);
    },
  });
  return (
    <Card>
      <Box component="h2" sx={sectionHeading}>
        Versions
      </Box>
      <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
        Going back makes a new version with the old content. Whether it is published and its dates
        do not change.
      </Box>
      <QueryGate query={list} inline>
        {(page) => (
          <Box
            component="ol"
            aria-label="Versions"
            sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gap: 1 }}
          >
            {page.results.map((r, i) => (
              <Box
                component="li"
                key={r.version}
                sx={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 1,
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  border: 1,
                  borderColor: 'divider',
                  borderRadius: 1,
                  p: 1,
                }}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Box component="p" sx={{ m: 0, typography: 'subtitle1' }}>
                    {`Version ${r.version}${i === 0 ? ' (current)' : ''}: ${r.reason}`}
                  </Box>
                  <Box component="p" sx={{ m: 0, typography: 'body2', color: 'text.secondary' }}>
                    {`${r.actor_name}, ${whenWords(r.created_at)}`}
                  </Box>
                </Box>
                {i > 0 && (
                  <Button
                    variant="secondary"
                    aria-label={`Go back to version ${r.version}`}
                    disabled={rollback.isPending}
                    onClick={() => {
                      rollback.reset();
                      setAsking(r.version);
                    }}
                  >
                    Go back to this version
                  </Button>
                )}
              </Box>
            ))}
          </Box>
        )}
      </QueryGate>
      <Box>
        <Button
          variant="secondary"
          disabled={rollback.isPending}
          onClick={() => {
            rollback.reset();
            setAsking('previous');
          }}
        >
          Go back to the previous version
        </Button>
      </Box>
      {asking !== null && (
        <ConfirmPanel
          title={
            asking === 'previous'
              ? 'Go back to the previous version?'
              : `Go back to version ${asking}?`
          }
          confirmLabel="Go back"
          danger={false}
          pending={rollback.isPending}
          onConfirm={() => rollback.mutate(asking)}
          onCancel={() => {
            setAsking(null);
            rollback.reset();
          }}
        >
          The content returns to that version as a new version.
        </ConfirmPanel>
      )}
      <ApiProblem error={rollback.error} at={rollback.submittedAt} />
    </Card>
  );
}
