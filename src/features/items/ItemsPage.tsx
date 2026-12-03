import { useState } from 'react';
import Box from '@mui/material/Box';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Plus, Tag, Upload } from 'components/icons';
import { api, ApiError, rowsOf } from '../../api';
import type { components } from '../../api';
import { useCurrentMe } from '../../auth/guards';
import { describeError } from '../../components/ErrorSummary';
import { FirstRun, useFirstRun } from '../../components/FirstRun';
import {
  activeAttributes,
  attributeText,
  categoriesKey,
  listCategories,
} from '../categories/categoryApi';
import { Forbidden } from '../../pages/Forbidden';
import { averageCost, costText, ghs, itemStatusBadge, itemStatuses } from './labels';
import {
  DataTable,
  EmptyState,
  FilterForm,
  LinkButton,
  PageHeader,
  SelectField,
  StatusWord,
  TextField,
} from '../../components/ui';
import type { Column } from '../../components/ui';

type S = components['schemas'];
type Item = S['Item'] | S['ItemWithCost'];
type Filters = {
  q: string;
  status: S['ItemStatus'] | '';
  category: string;
  brand: string;
};
const none: Filters = { q: '', status: '', category: '', brand: '' };

export function ItemsPage() {
  const me = useCurrentMe();
  const canManage = me.permissions.includes('items.manage');
  const canImport = me.permissions.includes('items.import');
  // The cost list is asked for only when /me says this user may see cost; the base list never has it.
  const withCost = me.permissions.includes('items.view_cost');
  const firstRun = useFirstRun();
  const [filters, setFilters] = useState(none);
  const [draft, setDraft] = useState(none);
  const [page, setPage] = useState(1);
  const categories = useQuery({ queryKey: categoriesKey, queryFn: listCategories });
  // The category filter that was applied (not the draft) decides which attribute columns show.
  const shownAttributes = activeAttributes(
    categories.data?.find((c) => String(c.id) === filters.category),
  ).slice(0, 3);
  const brands = useQuery({
    queryKey: ['items', 'brands'],
    queryFn: () => api('get', '/api/v1/brands/'),
  });
  const list = useQuery({
    placeholderData: (prev) => prev,
    queryKey: ['items', 'list', withCost, filters, page],
    queryFn: () => {
      const query = {
        page,
        q: filters.q || undefined,
        status: filters.status || undefined,
        category_id: filters.category ? Number(filters.category) : undefined,
        brand_id: filters.brand ? Number(filters.brand) : undefined,
      };
      return withCost
        ? api('get', '/api/v1/costed-items/', { query })
        : api('get', '/api/v1/items/', { query });
    },
  });

  const data = list.data;
  if (list.error instanceof ApiError && list.error.kind === 'forbidden') return <Forbidden />;
  const columns: Column<Item>[] = [
    {
      id: 'name',
      header: 'Name',
      cell: (item) => (
        <Box component="span" sx={{ display: 'flex', flexDirection: 'column' }}>
          <Box
            component={Link}
            to={`/items/${item.id}`}
            sx={{
              display: 'inline-flex',
              minHeight: 44,
              alignItems: 'center',
              fontWeight: 600,
              color: 'text.primary',
              textDecoration: 'underline',
            }}
          >
            {item.name}
          </Box>
          <Box component="span" sx={{ fontSize: '0.875rem', color: 'text.secondary' }}>
            {item.sku} · {item.brand_name ?? 'No brand'}
          </Box>
        </Box>
      ),
    },
    {
      id: 'price',
      header: 'Selling price',
      align: 'right',
      cell: (item) => (item.selling_price ? ghs(item.selling_price) : 'No selling price yet'),
    },
    ...shownAttributes.map((a): Column<Item> => ({
      id: `attr-${a.internal_key}`,
      header: a.name,
      cell: (item) => attributeText(item.dynamic_attributes?.[a.internal_key]),
    })),
    ...(withCost && (data ? rowsOf(data) : []).some((i) => averageCost(i) !== undefined)
      ? [
          {
            id: 'cost',
            header: 'Average cost',
            align: 'right' as const,
            cell: (item: Item) =>
              averageCost(item) !== undefined ? costText(averageCost(item) ?? null) : '',
          },
        ]
      : []),
    {
      id: 'status',
      header: 'Status',
      cell: (item) => (
        <StatusWord
          status={itemStatusBadge[item.status].status}
          label={itemStatusBadge[item.status].label}
        />
      ),
    },
  ];
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader
        title="Items"
        actions={
          <>
            {canImport && (
              <LinkButton to="/items/import" icon={Upload} variant="secondary">
                Import from CSV
              </LinkButton>
            )}
            {canManage && (
              <LinkButton to="/categories" icon={Tag} variant="secondary">
                Manage categories
              </LinkButton>
            )}
            {canManage && (
              <LinkButton to="/items/new" icon={Plus}>
                Add an item
              </LinkButton>
            )}
          </>
        }
      />
      {firstRun ? (
        <FirstRun />
      ) : (
        <>
          <FilterForm
            onSubmit={() => {
              setFilters(draft);
              setPage(1);
            }}
            search={
              <TextField
                label="Search by name, SKU or brand"
                value={draft.q}
                onChange={(e) => setDraft({ ...draft, q: e.target.value })}
              />
            }
          >
            <SelectField
              label="Category"
              value={draft.category}
              onChange={(e) => setDraft({ ...draft, category: e.target.value })}
            >
              <option value="">All</option>
              {(categories.data ?? [])
                // Deactivated categories stay filterable only while they are the chosen one.
                .filter((c) => c.is_active || String(c.id) === draft.category)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </SelectField>
            <SelectField
              label="Brand"
              value={draft.brand}
              onChange={(e) => setDraft({ ...draft, brand: e.target.value })}
            >
              <option value="">All</option>
              {(brands.data ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {b.is_active ? '' : ' (deactivated)'}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Status"
              value={draft.status}
              onChange={(e) => setDraft({ ...draft, status: e.target.value as Filters['status'] })}
            >
              <option value="">All</option>
              {itemStatuses.map((s) => (
                <option key={s} value={s}>
                  {itemStatusBadge[s].label}
                </option>
              ))}
            </SelectField>
          </FilterForm>
          <DataTable
            caption="Items"
            columns={columns}
            rows={data ? rowsOf(data) : []}
            rowKey={(i) => String(i.id)}
            state={list.isPending ? 'loading' : list.isError && !data ? 'error' : 'ready'}
            errorMessage={list.isError ? describeError(list.error).title : undefined}
            onRetry={() => void list.refetch()}
            empty={
              <EmptyState
                icon={Tag}
                title="No items match"
                description="Change the search or the filters."
              />
            }
            pagination={
              data && data.count > data.page_size
                ? {
                    page: data.page,
                    pageCount: Math.ceil(data.count / data.page_size),
                    onPageChange: setPage,
                  }
                : undefined
            }
          />
        </>
      )}
    </Box>
  );
}
