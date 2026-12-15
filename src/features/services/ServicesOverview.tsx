import { useState } from 'react';
import Box from '@mui/material/Box';
import { useQuery } from '@tanstack/react-query';
import { Construction } from 'components/icons';
import { api } from '../../api';
import type { components } from '../../api';
import { describeError } from '../../components/ErrorSummary';
import {
  DataTable,
  EmptyState,
  FilterForm,
  PageHeader,
  SelectField,
  TextField,
} from '../../components/ui';
import type { Column } from '../../components/ui';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { useCurrentMe } from '../../auth/guards';
import { Link } from 'react-router-dom';
import { jobPath, priorityWords, statusOrder, statusTone, statusWords } from './labels';
import { ServicesNav } from './ServicesNav';

type Job = components['schemas']['ServiceJob'];
const PAGE = 20;

const columns: Column<Job>[] = [
  {
    id: 'job',
    header: 'Job',
    cell: (j) => (
      <Box component="span" sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        <Box
          component={Link}
          to={jobPath(j.id)}
          aria-label={`Open job ${j.reference}`}
          sx={{ display: 'inline-flex', alignItems: 'center', minHeight: 44 }}
        >
          {j.reference}
        </Box>
        {j.priority === 'urgent' && (
          <StatusBadge tone="warning">{priorityWords.urgent}</StatusBadge>
        )}
      </Box>
    ),
  },
  {
    id: 'status',
    header: 'Status',
    cell: (j) => (
      // A neutral soft chip does not reach the contrast AA needs, so a neutral status is drawn as an outline.
      <StatusBadge
        tone={statusTone[j.status]}
        variant={statusTone[j.status] === 'neutral' ? 'outline' : 'soft'}
      >
        {statusWords[j.status]}
      </StatusBadge>
    ),
  },
  {
    id: 'customer',
    header: 'Customer',
    cell: (j) => (
      <Box component="span" sx={{ display: 'flex', flexDirection: 'column' }}>
        <Box component="span" sx={{ overflowWrap: 'anywhere' }}>
          {j.customer.name}
        </Box>
        <Box component="span" sx={{ typography: 'body2', color: 'text.secondary' }}>
          {j.customer.phone}
        </Box>
      </Box>
    ),
  },
  {
    id: 'device',
    header: 'Device',
    cell: (j) => (
      <Box component="span" sx={{ overflowWrap: 'anywhere' }}>
        {j.device_description}
      </Box>
    ),
  },
  { id: 'type', header: 'Service', cell: (j) => j.service_type_name },
  { id: 'branch', header: 'Branch', cell: (j) => j.location_name },
];

/** The Services home: the jobs the API lets this user see, with a status filter and search. Scope is the server's call. */
export function ServicesOverview() {
  const canManage = useCurrentMe().permissions.includes('services.manage');
  const [draft, setDraft] = useState('');
  const [draftStatus, setDraftStatus] = useState('');
  const [applied, setApplied] = useState({ search: '', status: '' });
  const [page, setPage] = useState(1);
  const { search, status } = applied;
  const list = useQuery({
    placeholderData: (prev) => prev,
    queryKey: ['services', 'jobs', search, status, page],
    queryFn: () =>
      api('get', '/api/v1/service-jobs/', {
        query: {
          page,
          page_size: PAGE,
          ...(search && { search }),
          ...(status === '' && { open: 'true' as const }),
          ...(status !== '' && status !== 'all' && { status: status as Job['status'] }),
        },
      }),
  });
  const data = list.data;
  const noun = status === '' ? 'open job' : 'job';
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader title="Services" subtitle="Repairs, installations and other services." />
      <ServicesNav />
      {data && (
        <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
          {`${data.count} ${noun}${data.count === 1 ? '' : 's'}`}
        </Box>
      )}
      <FilterForm
        onSubmit={() => {
          setApplied({ search: draft.trim(), status: draftStatus });
          setPage(1);
        }}
        search={
          <TextField
            label="Search jobs"
            hint="Job number, device, customer name or phone"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
        }
      >
        <SelectField
          label="Status"
          value={draftStatus}
          onChange={(e) => setDraftStatus(e.target.value)}
        >
          <option value="">Open jobs</option>
          <option value="all">All jobs</option>
          {statusOrder.map((s) => (
            <option key={s} value={s}>
              {statusWords[s]}
            </option>
          ))}
        </SelectField>
      </FilterForm>
      <DataTable
        caption="Service jobs"
        columns={columns}
        rows={data?.results ?? []}
        rowKey={(j) => String(j.id)}
        state={list.isPending ? 'loading' : list.isError && !data ? 'error' : 'ready'}
        errorMessage={list.isError ? describeError(list.error).title : undefined}
        onRetry={() => void list.refetch()}
        empty={
          <EmptyState
            icon={Construction}
            title="No jobs match"
            description={
              search || status !== ''
                ? 'Change the search or the status.'
                : canManage
                  ? 'Receive a device with New job to start the first one.'
                  : 'Jobs appear here once a device is received.'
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
