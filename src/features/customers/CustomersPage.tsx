import { useState } from 'react';
import Box from '@mui/material/Box';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, ApiError } from '../../api';
import type { components } from '../../api';
import { describeError } from '../../components/ErrorSummary';
import { Download, Users } from 'components/icons';
import { useCurrentMe } from '../../auth/guards';
import { ApiProblem } from '../../components/ApiProblem';
import { saveBlob } from '../../api';
import { buildCustomerCsv } from './exportCustomers';
import { Forbidden } from '../../pages/Forbidden';
import {
  Button,
  DataTable,
  EmptyState,
  FilterForm,
  PageHeader,
  TextField,
} from '../../components/ui';
import type { Column } from '../../components/ui';

type Customer = components['schemas']['Customer'];
const PAGE = 20;

const columns: Column<Customer>[] = [
  {
    id: 'name',
    header: 'Customer',
    cell: (c) => (
      <Box component="span" sx={{ display: 'flex', flexDirection: 'column' }}>
        <Box
          component={Link}
          to={`/customers/${c.id}`}
          sx={{
            typography: 'subtitle1',
            overflowWrap: 'anywhere',
            display: 'inline-flex',
            minHeight: 44,
            alignItems: 'center',
            color: 'text.primary',
            textDecoration: 'underline',
          }}
        >
          {c.name}
        </Box>
        <Box component="span" sx={{ typography: 'body2', color: 'text.secondary' }}>
          {c.reference}
        </Box>
      </Box>
    ),
  },
  { id: 'phone', header: 'Phone', cell: (c) => c.phone },
  { id: 'email', header: 'Email', cell: (c) => c.email || '—' },
];

/** Customers the API lets this user see, searchable by name or phone. Scope is the server's call. */
export function CustomersPage() {
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const list = useQuery({
    placeholderData: (prev) => prev,
    queryKey: ['customers', 'list', search, page],
    queryFn: () =>
      api('get', '/api/v1/customers/', {
        query: { search: search || undefined, limit: PAGE, offset: (page - 1) * PAGE },
      }),
  });
  // Only holders of customers.edit (Super Admin, Warehouse Admin) are offered the file; the API still scopes every row.
  const canExport = useCurrentMe().permissions.includes('customers.edit');
  const [progress, setProgress] = useState('');
  const exporting = useMutation({
    mutationFn: () =>
      buildCustomerCsv(search, (done, total) => setProgress(`${done} of ${total} customers`)),
    onSuccess: (text) =>
      saveBlob({ blob: new Blob([text], { type: 'text/csv' }), filename: 'customers.csv' }),
  });
  const data = list.data;
  if (list.error instanceof ApiError && list.error.kind === 'forbidden') return <Forbidden />;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader
        title="Customers"
        actions={
          canExport ? (
            <Button
              variant="secondary"
              icon={Download}
              disabled={exporting.isPending}
              onClick={() => exporting.mutate()}
            >
              {exporting.isPending ? `Exporting ${progress}…` : 'Export customers (CSV)'}
            </Button>
          ) : undefined
        }
      />
      <ApiProblem error={exporting.error} at={exporting.submittedAt} />
      <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
        You see the customers your access allows: everyone, or only people who have bought at your
        branch.
      </Box>
      <FilterForm
        onSubmit={() => {
          setSearch(draft.trim());
          setPage(1);
        }}
        search={
          <TextField
            label="Search by name or phone"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
        }
      />
      <DataTable
        caption="Customers"
        columns={columns}
        rows={data?.results ?? []}
        rowKey={(c) => String(c.id)}
        state={list.isPending ? 'loading' : list.isError && !data ? 'error' : 'ready'}
        errorMessage={list.isError ? describeError(list.error).title : undefined}
        onRetry={() => void list.refetch()}
        empty={
          <EmptyState
            icon={Users}
            title="No customers match"
            description={
              search
                ? 'Change the search.'
                : 'Customers appear here after their first sale is recorded.'
            }
          />
        }
        pagination={
          data && data.count > PAGE
            ? {
                page,
                pageCount: Math.ceil(data.count / PAGE),
                onPageChange: setPage,
              }
            : undefined
        }
      />
    </Box>
  );
}
