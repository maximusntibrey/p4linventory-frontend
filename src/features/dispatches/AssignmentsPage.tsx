import { useState } from 'react';
import Box from '@mui/material/Box';
import { useQuery } from '@tanstack/react-query';
import { Plus, Truck } from 'components/icons';
import { api, ApiError, rowsOf } from '../../api';
import type { components } from '../../api';
import { useCurrentMe } from '../../auth/guards';
import { describeError } from '../../components/ErrorSummary';
import {
  DataTable,
  EmptyState,
  LinkButton,
  PageHeader,
  SelectField,
  StatusWord,
  Toolbar,
} from '../../components/ui';
import type { Column } from '../../components/ui';
import { formatAccra } from '../../lib/time';
import { Forbidden } from '../../pages/Forbidden';

type Assignment = components['schemas']['Assignment'];
type Word = 'pending' | 'approved' | 'rejected';

// Assignment words (CR7): pending = waiting for the branch, approved, rejected = back in the warehouse's unassigned stock.
const words: Record<Word, { status: 'in-transit' | 'completed' | 'rejected'; label: string }> = {
  pending: { status: 'in-transit', label: 'Pending approval' },
  approved: { status: 'completed', label: 'Approved' },
  rejected: { status: 'rejected', label: 'Rejected' },
};
const wordOf = (s: string) => words[s as Word] ?? words.pending;

/**
 * Assignments of warehouse stock to branches with their status. Super Admin and Warehouse Admin see what they sent,
 * a Branch Admin only what is coming to the own branch (the server scopes the list). A pending one opens the receive
 * screen, where it is approved or rejected with a reason.
 */
export function AssignmentsPage() {
  const permissions = useCurrentMe().permissions;
  const canCreate = permissions.includes('dispatches.create');
  const canDecide = permissions.includes('dispatches.receive');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const list = useQuery({
    placeholderData: (prev) => prev,
    queryKey: ['assignments', status, page],
    queryFn: () =>
      api('get', '/api/v1/assignments/', {
        query: { page, status: (status || undefined) as Word | undefined },
      }),
  });
  const data = list.data;
  if (list.error instanceof ApiError && list.error.kind === 'forbidden') return <Forbidden />;
  const columns: Column<Assignment>[] = [
    {
      id: 'ref',
      header: 'Reference',
      cell: (a) => (
        <Box component="span" sx={{ typography: 'subtitle1' }}>
          {a.reference}
        </Box>
      ),
    },
    { id: 'route', header: 'From and to', cell: (a) => `${a.warehouse.name} to ${a.branch.name}` },
    {
      id: 'lines',
      header: 'Items',
      cell: (a) => (
        <Box component="span" sx={{ display: 'flex', flexDirection: 'column' }}>
          {a.lines.map((l) => (
            <span key={l.id}>
              {l.quantity} × {l.item_name}
              {l.quantity_accepted !== null && l.quantity_accepted !== l.quantity
                ? ` (${l.quantity_accepted} accepted)`
                : ''}
            </span>
          ))}
        </Box>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      cell: (a) => (
        <Box
          component="span"
          sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 0.5 }}
        >
          <StatusWord status={wordOf(a.status).status} label={wordOf(a.status).label} />
          {a.returned_to_unassigned && (
            <Box component="span" sx={{ typography: 'body2' }}>
              Returned to {a.warehouse.name} unassigned stock
            </Box>
          )}
          {a.partial && <Box component="span">Partly accepted</Box>}
        </Box>
      ),
    },
    {
      id: 'who',
      header: 'Assigned and decided',
      cell: (a) => (
        <Box component="span" sx={{ typography: 'body2', color: 'text.secondary' }}>
          Assigned by {a.assigned_by}, {formatAccra(a.assigned_at)}
          {a.decided_by && a.decided_at
            ? `. Decided by ${a.decided_by}, ${formatAccra(a.decided_at)}`
            : ''}
          {a.decision_note ? `. Note: ${a.decision_note}` : ''}
        </Box>
      ),
    },
    {
      id: 'actions',
      header: 'Actions',
      cell: (a) =>
        canDecide && a.status === 'pending' ? (
          <LinkButton
            to={`/receive/${a.id}`}
            variant="secondary"
            aria-label={`Approve or reject assignment ${a.reference}`}
          >
            Approve or reject
          </LinkButton>
        ) : null,
    },
  ];
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader
        title="Assignments"
        subtitle="Warehouse stock sent to branches, and what each branch decided."
        actions={
          canCreate ? (
            <LinkButton to="/assignments/new" icon={Plus}>
              Assign to branches
            </LinkButton>
          ) : undefined
        }
      />
      <Toolbar>
        <Box sx={{ width: { xs: '100%', sm: 220 } }}>
          <SelectField
            label="Status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {(Object.keys(words) as Word[]).map((w) => (
              <option key={w} value={w}>
                {words[w].label}
              </option>
            ))}
          </SelectField>
        </Box>
      </Toolbar>
      <DataTable
        caption="Assignments"
        columns={columns}
        rows={data ? rowsOf(data) : []}
        rowKey={(a) => String(a.id)}
        state={list.isPending ? 'loading' : list.isError && !data ? 'error' : 'ready'}
        errorMessage={list.isError ? describeError(list.error).title : undefined}
        onRetry={() => void list.refetch()}
        empty={
          <EmptyState icon={Truck} title="No assignments match" description="Change the status." />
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
    </Box>
  );
}
