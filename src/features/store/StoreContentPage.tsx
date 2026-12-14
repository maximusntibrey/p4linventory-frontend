import { useState } from 'react';
import type { FormEvent } from 'react';
import Box from '@mui/material/Box';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, Link } from 'react-router-dom';
import { Plus, ScrollText, Search } from 'components/icons';
import { api, ApiError } from '../../api';
import { newIdempotencyKey } from '../../api/client';
import { ApiProblem } from '../../components/ApiProblem';
import { describeError } from '../../components/ErrorSummary';
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  PageHeader,
  SelectField,
  StatusBadge,
  TextField,
} from '../../components/ui';
import type { Column } from '../../components/ui';
import {
  kindOrder,
  kindWords,
  liveOrder,
  liveTone,
  liveWords,
  storeBlockPath,
  whenWords,
} from './labels';
import type { CmsBlock, CmsKind } from './labels';

const PAGE = 20;
export const cmsListKey = ['store', 'blocks'] as const;

const columns: Column<CmsBlock>[] = [
  {
    id: 'block',
    header: 'Block',
    cell: (b) => (
      <Box component="span" sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        <Box
          component={Link}
          to={storeBlockPath(b.id)}
          aria-label={`Edit ${b.title || kindWords[b.kind]}`}
          sx={{
            typography: 'subtitle1',
            overflowWrap: 'anywhere',
            minHeight: 44,
            display: 'inline-flex',
            alignItems: 'center',
          }}
        >
          {b.title || `Untitled ${kindWords[b.kind].toLowerCase()}`}
        </Box>
        {b.slug && (
          <Box component="span" sx={{ typography: 'body2', color: 'text.secondary' }}>
            {`/${b.slug}`}
          </Box>
        )}
      </Box>
    ),
  },
  { id: 'kind', header: 'Kind', cell: (b) => kindWords[b.kind] },
  {
    id: 'state',
    header: 'State',
    cell: (b) => (
      <StatusBadge
        tone={liveTone[b.live_state]}
        variant={liveTone[b.live_state] === 'neutral' ? 'outline' : 'soft'}
      >
        {liveWords[b.live_state]}
      </StatusBadge>
    ),
  },
  {
    id: 'schedule',
    header: 'Schedule',
    cell: (b) =>
      b.starts_at || b.ends_at ? (
        <Box component="span" sx={{ display: 'flex', flexDirection: 'column' }}>
          <span>{`From ${whenWords(b.starts_at)}`}</span>
          <span>{`Until ${whenWords(b.ends_at)}`}</span>
        </Box>
      ) : (
        'No dates'
      ),
  },
];

/** Store content: every banner, slide, promo, announcement, collection and page the API lists, with a way to start a new one. */
export function StoreContentPage() {
  const [kind, setKind] = useState('');
  const [state, setState] = useState('');
  const [applied, setApplied] = useState({ kind: '', state: '' });
  const [page, setPage] = useState(1);
  const list = useQuery({
    placeholderData: (prev) => prev,
    queryKey: [...cmsListKey, applied.kind, applied.state, page],
    queryFn: () =>
      api('get', '/api/v1/cms/blocks/', {
        query: {
          page,
          page_size: PAGE,
          ...(applied.kind && { kind: applied.kind as CmsKind }),
          ...(applied.state && { live_state: applied.state as CmsBlock['live_state'] }),
        },
      }),
  });
  const data = list.data;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader
        title="Store content"
        subtitle="Banners, slides, promo blocks, the announcement bar, collections and pages shown on the website."
      />
      <NewBlock />
      <Box
        component="form"
        role="search"
        aria-label="Filter store content"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          setApplied({ kind, state });
          setPage(1);
        }}
        sx={{
          display: 'grid',
          gap: 1.5,
          gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr)) auto' },
          alignItems: 'end',
        }}
      >
        <SelectField label="Kind" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">All kinds</option>
          {kindOrder.map((k) => (
            <option key={k} value={k}>
              {kindWords[k]}
            </option>
          ))}
        </SelectField>
        <SelectField label="State" value={state} onChange={(e) => setState(e.target.value)}>
          <option value="">Any state</option>
          {liveOrder.map((s) => (
            <option key={s} value={s}>
              {liveWords[s]}
            </option>
          ))}
        </SelectField>
        <Button type="submit" variant="secondary" icon={Search}>
          Apply filters
        </Button>
      </Box>
      <DataTable
        caption="Store content blocks"
        columns={columns}
        rows={data?.results ?? []}
        rowKey={(b) => String(b.id)}
        state={list.isPending ? 'loading' : list.isError && !data ? 'error' : 'ready'}
        errorMessage={list.isError ? describeError(list.error).title : undefined}
        onRetry={() => void list.refetch()}
        empty={
          <EmptyState
            icon={ScrollText}
            title="No content blocks"
            description={
              applied.kind || applied.state
                ? 'Change the filters.'
                : 'Start one with New block above.'
            }
          />
        }
        pagination={
          data && data.count > PAGE
            ? { page, pageCount: Math.ceil(data.count / PAGE), onPageChange: setPage }
            : undefined
        }
      />
    </Box>
  );
}

/** Starts a block as a draft, then opens it. Which kinds need a slug is the server's call; its answer shows on the field. */
function NewBlock() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [kind, setKind] = useState<CmsKind>('banner');
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const create = useMutation({
    mutationFn: () =>
      api('post', '/api/v1/cms/blocks/', {
        body: {
          kind,
          ...(title.trim() && { title: title.trim() }),
          ...(slug.trim() && { slug: slug.trim() }),
        },
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: async (made) => {
      await qc.invalidateQueries({ queryKey: cmsListKey });
      nav(storeBlockPath(made.id));
    },
  });
  const server = create.error instanceof ApiError ? create.error : undefined;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };
  return (
    <Card>
      <Box
        component="form"
        onSubmit={submit}
        noValidate
        aria-label="New block"
        sx={{ display: 'grid', gap: 1.5 }}
      >
        <Box component="h2" sx={{ m: 0, typography: 'h4' }}>
          New block
        </Box>
        <SelectField label="Kind" value={kind} onChange={(e) => setKind(e.target.value as CmsKind)}>
          {kindOrder.map((k) => (
            <option key={k} value={k}>
              {kindWords[k]}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          error={server?.fieldError('title')}
        />
        <TextField
          label="Slug"
          hint="The address name of a page or collection, such as returns."
          value={slug}
          onChange={(e) => setSlug(e.target.value)}
          error={server?.fieldError('slug')}
        />
        <ApiProblem error={create.error} at={create.submittedAt} />
        <Box>
          <Button type="submit" icon={Plus} loading={create.isPending}>
            Create draft
          </Button>
        </Box>
      </Box>
    </Card>
  );
}
