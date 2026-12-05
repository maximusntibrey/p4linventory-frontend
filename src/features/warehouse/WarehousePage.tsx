import { useState } from 'react';
import Box from '@mui/material/Box';
import { useQuery } from '@tanstack/react-query';
import { Boxes } from 'components/icons';
import { ApiError } from '../../api';
import { useCurrentMe } from '../../auth/guards';
import { describeError } from '../../components/ErrorSummary';
import { FirstRun, useFirstRunState } from '../../components/FirstRun';
import { Forbidden } from '../../pages/Forbidden';
import {
  DataTable,
  EmptyState,
  FilterForm,
  PageHeader,
  SelectField,
  StatusWord,
  TextField,
} from '../../components/ui';
import type { Column } from '../../components/ui';
import { activeAttributes, categoriesKey, listCategories } from '../categories/categoryApi';
import { attributeText } from '../categories/categoryApi';
import { listWarehouseSummary, noFilters, warehouseSummaryKey } from './warehouseApi';
import type { SummaryFilters, WarehouseSummaryRow as Row } from './warehouseApi';

const figure = (
  id: 'total' | 'unassigned' | 'in_transit' | 'assigned',
  header: string,
): Column<Row> => ({
  id,
  header,
  align: 'right',
  // A null figure is one this role is not allowed to see (a Branch Admin sees own assignments only).
  cell: (r) => r[id] ?? 'Not shown',
});

const columnsFor = (rows: Row[]): Column<Row>[] => [
  {
    id: 'item',
    header: 'Item',
    cell: (r) => (
      <Box component="span" sx={{ display: 'flex', flexDirection: 'column' }}>
        <Box component="span" sx={{ typography: 'subtitle1' }}>
          {r.name}
        </Box>
        <Box component="span" sx={{ typography: 'body1', color: 'text.secondary' }}>
          {r.sku}
        </Box>
        {r.assignments.length > 0 && (
          <Box component="span" sx={{ typography: 'body2', color: 'text.secondary' }}>
            {r.assignments.map((a) => `${a.branch_name}: ${a.quantity}`).join(' · ')}
          </Box>
        )}
      </Box>
    ),
  },
  // The category's show-in-list attributes, as the server sent them with each row.
  ...(rows[0]?.list_columns ?? []).slice(0, 3).map((c): Column<Row> => ({
    id: `attr-${c.key}`,
    header: c.name,
    cell: (r) => {
      const v = r.list_columns.find((x) => x.key === c.key);
      return v ? attributeText(v.value) : '';
    },
  })),
  figure('total', 'Total'),
  figure('unassigned', 'Unassigned'),
  figure('in_transit', 'In transit'),
  figure('assigned', 'Assigned'),
  {
    id: 'flags',
    header: 'Flags',
    cell: (r) =>
      r.zero_stock ? (
        <StatusWord status="out" label="Zero stock" />
      ) : r.low_stock ? (
        <StatusWord status="low" label="Low stock" />
      ) : (
        <StatusWord status="in-stock" label="OK" />
      ),
  },
];

/**
 * Warehouse page guard. A user whose /me lacks `warehouse.view` gets the forbidden state and no request is
 * made, because the screen body (with its hooks) is not mounted at all. What a role sees inside (all, own
 * assignments, or a 403 for Front Staff) is the server's decision and is only shown here.
 */
export function WarehousePage() {
  const allowed = useCurrentMe().permissions.includes('warehouse.view');
  return allowed ? <WarehouseContent /> : <Forbidden />;
}

const YES_NO = [
  { value: 'true', label: 'Yes' },
  { value: 'false', label: 'No' },
];

function WarehouseContent() {
  const state = useFirstRunState();
  const [filters, setFilters] = useState<SummaryFilters>(noFilters);
  const [draft, setDraft] = useState<SummaryFilters>(noFilters);
  const [page, setPage] = useState(1);
  const categories = useQuery({ queryKey: categoriesKey, queryFn: listCategories });
  const list = useQuery({
    enabled: state === 'ready',
    placeholderData: (prev) => prev,
    queryKey: warehouseSummaryKey(filters, page),
    queryFn: () => listWarehouseSummary(filters, page),
    retry: false,
  });

  if (list.error instanceof ApiError && list.error.kind === 'forbidden') return <Forbidden />;
  const data = list.data;
  const searchable = activeAttributes(
    categories.data?.find((c) => String(c.id) === draft.category),
  ).filter((a) => a.is_searchable);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader
        title="Warehouse"
        subtitle="Total, unassigned, in transit and assigned, by item."
      />
      {state === 'first-run' ? (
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
                label="Search by item name, SKU or attribute"
                value={draft.q}
                onChange={(e) => setDraft({ ...draft, q: e.target.value })}
              />
            }
          >
            <SelectField
              label="Category"
              value={draft.category}
              // Attribute filters belong to one category, so they are cleared with it.
              onChange={(e) => setDraft({ ...draft, category: e.target.value, attr: {} })}
            >
              <option value="">All</option>
              {(categories.data ?? [])
                .filter((c) => c.is_active || String(c.id) === draft.category)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </SelectField>
            <SelectField
              label="Item status"
              value={draft.status}
              onChange={(e) =>
                setDraft({ ...draft, status: e.target.value as SummaryFilters['status'] })
              }
            >
              <option value="">All</option>
              <option value="active">Active</option>
              <option value="draft">Draft</option>
            </SelectField>
            <SelectField
              label="Stock level"
              value={draft.flag}
              onChange={(e) =>
                setDraft({ ...draft, flag: e.target.value as SummaryFilters['flag'] })
              }
            >
              <option value="">All</option>
              <option value="low">Low stock</option>
              <option value="zero">Zero stock</option>
            </SelectField>
            {searchable.map((a) => {
              const set = (v: string) =>
                setDraft({ ...draft, attr: { ...draft.attr, [a.internal_key]: v } });
              const label = a.unit ? `${a.name} (${a.unit})` : a.name;
              const options =
                a.data_type === 'boolean'
                  ? YES_NO
                  : a.data_type === 'select' || a.data_type === 'multiselect'
                    ? a.options.map((o) => ({ value: o, label: o }))
                    : null;
              return options ? (
                <SelectField
                  key={a.internal_key}
                  label={label}
                  value={draft.attr[a.internal_key] ?? ''}
                  onChange={(e) => set(e.target.value)}
                >
                  <option value="">All</option>
                  {options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </SelectField>
              ) : (
                <TextField
                  key={a.internal_key}
                  label={label}
                  type={a.data_type === 'date' ? 'date' : 'text'}
                  value={draft.attr[a.internal_key] ?? ''}
                  onChange={(e) => set(e.target.value)}
                />
              );
            })}
          </FilterForm>
          <DataTable
            caption="Warehouse stock"
            columns={columnsFor(data?.results ?? [])}
            rows={data?.results ?? []}
            rowKey={(r) => String(r.item_id)}
            state={
              state === 'loading' || list.isPending
                ? 'loading'
                : list.isError && !data
                  ? 'error'
                  : 'ready'
            }
            errorMessage={list.isError ? describeError(list.error).title : undefined}
            onRetry={() => void list.refetch()}
            empty={
              <EmptyState
                icon={Boxes}
                title="No warehouse stock matches"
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
