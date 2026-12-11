import { useState } from 'react';
import Box from '@mui/material/Box';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Plus, Tag, Upload } from 'components/icons';
import { api, ApiError, rowsOf } from '../../api';
import type { components, paths } from '../../api';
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
import { AttributeFilterFields, attrQuery } from './AttributeFilters';
import type { AttrDraft } from './AttributeFilters';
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
type ItemsQuery = NonNullable<paths['/api/v1/items/']['get']['parameters']['query']>;
type Filters = {
  q: string;
  status: S['ItemStatus'] | '';
  category: string;
  /** Searchable-attribute filters of the chosen category (type-aware, see AttributeFilters). */
  attr: AttrDraft;
};
const none: Filters = { q: '', status: '', category: '', attr: {} };

export function ItemsPage() {
  const me = useCurrentMe();
  const canManage = me.permissions.includes('items.manage');
  const canImport = me.permissions.includes('items.import');
  const canPrice = me.permissions.includes('prices.manage');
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
  ).filter((a) => a.show_in_list && !a.is_locked);
  const searchable = activeAttributes(
    categories.data?.find((c) => String(c.id) === draft.category),
  ).filter((a) => a.is_searchable);
  const list = useQuery({
    placeholderData: (prev) => prev,
    queryKey: ['items', 'list', withCost, filters, page],
    queryFn: () => {
      const query = {
        page,
        q: filters.q || undefined,
        status: filters.status || undefined,
        category_id: filters.category ? Number(filters.category) : undefined,
        // The attribute filters belong to the chosen category; the API refuses them without it.
        attr:
          filters.category && Object.keys(attrQuery(filters.attr)).length
            ? attrQuery(filters.attr)
            : undefined,
      } as ItemsQuery;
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
            {item.sku}
          </Box>
          {canPrice && item.needs_minimum && (
            <Box component="span" sx={{ display: 'inline-flex', pt: 0.5 }}>
              <StatusWord status="low" label="Set minimum" />
            </Box>
          )}
        </Box>
      ),
    },
    {
      id: 'brand',
      header: 'Brand',
      // An item from before CR18 may have no brand yet.
      cell: (item) => item.brand ?? 'No brand yet',
    },
    {
      id: 'price',
      header: 'List price',
      align: 'right',
      cell: (item) =>
        item.max_price ? (
          <Box component="span" sx={{ display: 'flex', flexDirection: 'column' }}>
            <span>{ghs(item.max_price)}</span>
            {item.min_price && (
              <Box component="span" sx={{ typography: 'body2', color: 'text.secondary' }}>
                Minimum {ghs(item.min_price)}
              </Box>
            )}
          </Box>
        ) : (
          'No price yet'
        ),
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
                label="Search by name or SKU"
                value={draft.q}
                onChange={(e) => setDraft({ ...draft, q: e.target.value })}
              />
            }
          >
            <SelectField
              label="Category"
              value={draft.category}
              // Attribute filters belong to one category, so they go with it.
              onChange={(e) => setDraft({ ...draft, category: e.target.value, attr: {} })}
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
            <AttributeFilterFields
              attributes={searchable}
              draft={draft.attr}
              onChange={(attr) => setDraft({ ...draft, attr })}
            />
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
