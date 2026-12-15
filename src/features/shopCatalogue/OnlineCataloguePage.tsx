import { useState } from 'react';
import type { FormEvent } from 'react';
import Box from '@mui/material/Box';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Search, Tag } from 'components/icons';
import { api } from '../../api';
import { rowsOf } from '../../api/page';
import { describeError } from '../../components/ErrorSummary';
import {
  Button,
  DataTable,
  EmptyState,
  PageHeader,
  SelectField,
  StatusBadge,
  TextField,
} from '../../components/ui';
import type { Column } from '../../components/ui';
import { onlineItemPath, priceWords, shelves } from './labels';
import type { OnlineItem } from './labels';

const PAGE = 20;
export const onlineListKey = ['shop', 'online-items'] as const;

const columns: Column<OnlineItem>[] = [
  {
    id: 'item',
    header: 'Item',
    cell: (r) => (
      <Box component="span" sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        <Box
          component={Link}
          to={onlineItemPath(r.id)}
          aria-label={`Edit online details of ${r.name}`}
          sx={{
            typography: 'subtitle1',
            overflowWrap: 'anywhere',
            minHeight: 44,
            display: 'inline-flex',
            alignItems: 'center',
          }}
        >
          {r.name}
        </Box>
        <Box component="span" sx={{ typography: 'body2', color: 'text.secondary' }}>
          {r.sku}
        </Box>
      </Box>
    ),
  },
  {
    id: 'state',
    header: 'On the website',
    cell: (r) => (
      <StatusBadge
        tone={r.published ? 'success' : 'neutral'}
        variant={r.published ? 'soft' : 'outline'}
      >
        {r.published ? 'Published' : 'Not published'}
      </StatusBadge>
    ),
  },
  {
    id: 'shelves',
    header: 'Shelves',
    cell: (r) => {
      const on = shelves.filter((s) => r[s.flag]).map((s) => s.label);
      return on.length ? on.join(', ') : 'None';
    },
  },
  { id: 'price', header: 'Price (read-only)', cell: (r) => priceWords(r.max_price) },
];

/** Online catalogue: every item with its publish state. What the server refuses shows in words. */
export function OnlineCataloguePage() {
  const [q, setQ] = useState('');
  const [published, setPublished] = useState('');
  const [applied, setApplied] = useState({ q: '', published: '' });
  const [page, setPage] = useState(1);
  const list = useQuery({
    placeholderData: (prev) => prev,
    queryKey: [...onlineListKey, applied.q, applied.published, page],
    queryFn: () =>
      api('get', '/api/v1/online-items/', {
        query: {
          page,
          page_size: PAGE,
          ...(applied.q && { q: applied.q }),
          ...(applied.published && { published: applied.published as 'true' | 'false' }),
        },
      }),
  });
  const data = list.data;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader
        title="Online catalogue"
        subtitle="Choose which items the website shows, which shelves they sit on and how they appear in search. Price comes from the price list."
      />
      <Box
        component="form"
        role="search"
        aria-label="Filter the online catalogue"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          setApplied({ q: q.trim(), published });
          setPage(1);
        }}
        sx={{
          display: 'grid',
          gap: 1.5,
          gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr)) auto' },
          alignItems: 'end',
        }}
      >
        <TextField
          label="Search by name, SKU or slug"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <SelectField
          label="On the website"
          value={published}
          onChange={(e) => setPublished(e.target.value)}
        >
          <option value="">All items</option>
          <option value="true">Published</option>
          <option value="false">Not published</option>
        </SelectField>
        <Button type="submit" variant="secondary" icon={Search}>
          Apply filters
        </Button>
      </Box>
      <DataTable
        caption="Online catalogue items"
        columns={columns}
        rows={data ? rowsOf(data) : []}
        rowKey={(r) => String(r.id)}
        state={list.isPending ? 'loading' : list.isError && !data ? 'error' : 'ready'}
        errorMessage={list.isError ? describeError(list.error).title : undefined}
        onRetry={() => void list.refetch()}
        empty={
          <EmptyState
            icon={Tag}
            title="No items found"
            description={
              applied.q || applied.published ? 'Change the filters.' : 'No items exist yet.'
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
