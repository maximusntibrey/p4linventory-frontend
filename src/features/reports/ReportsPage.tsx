import { useState } from 'react';
import type { FormEvent } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Download } from 'components/icons';
import { api, apiFile, apiReportFile, saveBlob } from '../../api';
import { rowsOf } from '../../api';
import type { ReportFormat } from '../../api';
import type { components, paths } from '../../api';
import { useCurrentMe } from '../../auth/guards';
import { ApiProblem } from '../../components/ApiProblem';
import { QueryGate } from '../../components/QueryGate';
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  PageHeader,
  SegmentedControl,
  SelectField,
  TextField,
} from '../../components/ui';
import type { Column } from '../../components/ui';
import { formatAccra } from '../../lib/time';
import { Forbidden } from '../../pages/Forbidden';
import { paymentCodes, paymentLabel } from '../sales/labels';
import { useBranchFilter } from '../workingBranch/BranchFilter';
import { BranchScope } from '../workingBranch/BranchScope';

type Doc = components['schemas']['ReportDocument'];
type Kind = 'sales' | 'stock';
type View = Kind | 'history';
type Row = Record<string, unknown>;
type SalesQuery = NonNullable<paths['/api/v1/reports/sales/']['get']['parameters']['query']>;
type StockQuery = NonNullable<paths['/api/v1/reports/stock/']['get']['parameters']['query']>;

const accraDay = (offsetDays = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Accra' }).format(
    new Date(Date.now() + offsetDays * 86_400_000),
  );

const humanise = (key: string) => {
  const words = key.replace(/_/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const isMoney = (key: string) => /(^|_)(total|price|amount|revenue)$/.test(key);
/** What the server sent, in words: money with GHS, booleans as Yes or No, nothing as a dash. */
const show = (key: string, v: unknown): string => {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (isMoney(key) && /^-?\d+(\.\d+)?$/.test(String(v))) return `GHS ${String(v)}`;
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
};

function Section({ name, rows }: { name: string; rows: Row[] }) {
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const columns: Column<Row>[] = keys.map((k, i) => ({
    id: k,
    header: humanise(k),
    align: i > 0 && (isMoney(k) || typeof rows[0]?.[k] === 'number') ? 'right' : 'left',
    cell: (r) => show(k, r[k]),
  }));
  return (
    <Box component="section" aria-label={humanise(name)} sx={{ display: 'grid', gap: 1 }}>
      <Typography variant="h4" component="h3" sx={{ m: 0 }}>
        {humanise(name)}
      </Typography>
      <DataTable
        caption={humanise(name)}
        columns={columns}
        rows={rows.map((r, i) => ({ ...r, __row: i }))}
        rowKey={(r) => String(r.__row)}
        state="ready"
        stickyHeader={false}
        empty={<EmptyState title="Nothing in this period" description="No rows to show." />}
      />
    </Box>
  );
}

/** The report as the server built it: its filters, totals and tables. Nothing is calculated here. */
function ReportView({ doc }: { doc: Doc }) {
  return (
    <Box sx={{ display: 'grid', gap: 3 }}>
      <Box>
        <Typography variant="h3" component="h2" sx={{ m: 0 }}>
          {doc.title}
        </Typography>
        <Typography sx={{ color: 'text.secondary' }}>
          Generated {formatAccra(doc.generated_at)}
        </Typography>
      </Box>
      <Box
        component="dl"
        aria-label="Report filters"
        sx={{ m: 0, display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}
      >
        {Object.entries(doc.filters).map(([k, v]) => (
          <Box key={k}>
            <Typography component="dt" variant="caption" sx={{ color: 'text.secondary' }}>
              {k}
            </Typography>
            <Typography component="dd" sx={{ m: 0 }}>
              {v}
            </Typography>
          </Box>
        ))}
      </Box>
      <Box
        component="dl"
        aria-label="Totals"
        sx={{
          m: 0,
          display: 'grid',
          gap: 1.5,
          gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' },
        }}
      >
        {Object.entries(doc.summary).map(([k, v]) => (
          <Box
            key={k}
            sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5, minWidth: 0 }}
          >
            <Typography component="dt" variant="caption" sx={{ color: 'text.secondary' }}>
              {humanise(k)}
            </Typography>
            <Typography component="dd" variant="h4" sx={{ m: 0, overflowWrap: 'anywhere' }}>
              {show(k, v)}
            </Typography>
          </Box>
        ))}
      </Box>
      {Object.entries(doc.sections).map(([name, rows]) => (
        <Section key={name} name={name} rows={rows} />
      ))}
    </Box>
  );
}

const formats: { format: ReportFormat; label: string }[] = [
  { format: 'pdf', label: 'Download PDF' },
  { format: 'csv', label: 'Download CSV' },
  { format: 'xlsx', label: 'Download Excel' },
];

/** One report type: the period and filters, the result on screen, and the file downloads. The server decides scope (403 wrong_branch for another branch). */
function ReportPanel({ kind }: { kind: Kind }) {
  const { branch } = useBranchFilter();
  const [draft, setDraft] = useState({
    date_from: accraDay(-6),
    date_to: accraDay(),
    payment: '',
    flag: '',
    q: '',
  });
  const [applied, setApplied] = useState<typeof draft | null>(null);
  const [dateError, setDateError] = useState<string>();
  const set = (k: keyof typeof draft) => (e: { target: { value: string } }) =>
    setDraft({ ...draft, [k]: e.target.value });

  const query = (f: typeof draft) =>
    kind === 'sales'
      ? {
          date_from: f.date_from,
          date_to: f.date_to,
          branch,
          payment_method: f.payment || undefined,
        }
      : {
          date_from: f.date_from,
          date_to: f.date_to,
          location_id: branch,
          flag: f.flag || undefined,
          q: f.q.trim() || undefined,
        };
  const doc = useQuery({
    enabled: applied !== null,
    queryKey: ['reports', kind, applied, branch],
    queryFn: () =>
      kind === 'sales'
        ? api('get', '/api/v1/reports/sales/', { query: query(applied!) as SalesQuery })
        : api('get', '/api/v1/reports/stock/', { query: query(applied!) as StockQuery }),
  });
  const file = useMutation({
    mutationFn: (format: ReportFormat) =>
      apiReportFile(
        kind,
        query(applied ?? draft) as Record<string, string | number | undefined>,
        format,
      ),
    onSuccess: ({ blob, filename }) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  });
  const run = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.date_from || !draft.date_to) {
      setDateError('Choose both dates.');
      return;
    }
    if (draft.date_from > draft.date_to) {
      setDateError('The end date is before the start date.');
      return;
    }
    setDateError(undefined);
    setApplied(draft);
  };

  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <Card>
        <Box
          component="form"
          onSubmit={run}
          aria-label={`${humanise(kind)} report`}
          sx={{
            display: 'grid',
            gap: 1.5,
            gridTemplateColumns: {
              xs: '1fr',
              sm: 'repeat(2, minmax(0, 1fr))',
              md: 'repeat(4, minmax(0, 1fr))',
            },
            alignItems: 'end',
          }}
        >
          <TextField
            label="From"
            type="date"
            value={draft.date_from}
            onChange={set('date_from')}
            required
            error={dateError}
          />
          <TextField
            label="To"
            type="date"
            value={draft.date_to}
            onChange={set('date_to')}
            required
          />
          {kind === 'sales' ? (
            <SelectField label="Payment method" value={draft.payment} onChange={set('payment')}>
              <option value="">All</option>
              {paymentCodes.map((c) => (
                <option key={c} value={c}>
                  {paymentLabel(c)}
                </option>
              ))}
            </SelectField>
          ) : (
            <>
              <SelectField label="Stock level" value={draft.flag} onChange={set('flag')}>
                <option value="">All</option>
                <option value="low">Low stock</option>
                <option value="zero">Out of stock</option>
              </SelectField>
              <TextField
                label="Search item or SKU"
                value={draft.q}
                maxLength={100}
                autoComplete="off"
                onChange={set('q')}
              />
            </>
          )}
          <BranchScope />
          <Box>
            <Button type="submit">Show report</Button>
          </Box>
        </Box>
      </Card>
      {applied === null ? (
        <EmptyState
          title="Choose a period"
          description="Pick the dates and filters, then show the report. It is also what the downloads contain."
        />
      ) : (
        <>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }} data-no-print>
            {formats.map(({ format, label }) => (
              <Button
                key={format}
                variant="secondary"
                icon={Download}
                disabled={file.isPending}
                onClick={() => file.mutate(format)}
              >
                {file.isPending && file.variables === format ? 'Preparing…' : label}
              </Button>
            ))}
          </Box>
          <ApiProblem error={file.error} at={file.submittedAt} />
          {doc.isError ? (
            // The server's own words (for example "you can only report on your own branch"), not a generic 403 page.
            <ApiProblem error={doc.error} at={doc.errorUpdatedAt} />
          ) : (
            <QueryGate query={doc}>{(d) => <ReportView doc={d} />}</QueryGate>
          )}
        </>
      )}
    </Box>
  );
}

const periodWords = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' } as const;
const formatWords = { pdf: 'PDF', csv: 'CSV', xlsx: 'Excel' } as const;
type Stored = components['schemas']['GeneratedReport'];

/** The files the scheduler stored after each day, week and month: list, filter, download. They never change. */
function HistoryPanel() {
  const { branch } = useBranchFilter();
  const [period, setPeriod] = useState('');
  const [format, setFormat] = useState('');
  const [page, setPage] = useState(1);
  const list = useQuery({
    placeholderData: (prev) => prev,
    queryKey: ['reports', 'history', period, format, branch, page],
    queryFn: () =>
      api('get', '/api/v1/report-history/', {
        query: {
          page,
          branch,
          period: (period || undefined) as Stored['period'] | undefined,
          file_format: (format || undefined) as Stored['file_format'] | undefined,
        },
      }),
  });
  const download = useMutation({
    mutationFn: (r: Stored) =>
      apiFile(`/api/v1/report-history/${r.id}/download/`, `sales-${r.period_key}.${r.file_format}`),
    onSuccess: saveBlob,
  });
  const data = list.data;
  const columns: Column<Stored>[] = [
    { id: 'period', header: 'Period', cell: (r) => `${periodWords[r.period]} ${r.period_key}` },
    {
      id: 'dates',
      header: 'Dates',
      cell: (r) => (r.date_from === r.date_to ? r.date_from : `${r.date_from} to ${r.date_to}`),
    },
    { id: 'branch', header: 'Branch', cell: (r) => r.branch?.name ?? 'All branches' },
    {
      id: 'format',
      header: 'File',
      cell: (r) => `${formatWords[r.file_format]}, ${Math.max(1, Math.round(r.size / 1024))} KB`,
    },
    { id: 'made', header: 'Made', cell: (r) => formatAccra(r.generated_at) },
    {
      id: 'get',
      header: 'Download',
      cell: (r) => (
        <Button
          variant="secondary"
          icon={Download}
          disabled={download.isPending}
          aria-label={`Download ${periodWords[r.period].toLowerCase()} report ${r.period_key} as ${formatWords[r.file_format]}`}
          onClick={() => download.mutate(r)}
        >
          Download
        </Button>
      ),
    },
  ];
  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <Card>
        <Box
          sx={{
            display: 'grid',
            gap: 1.5,
            gridTemplateColumns: {
              xs: '1fr',
              sm: 'repeat(2, minmax(0, 1fr))',
              md: 'repeat(3, minmax(0, 1fr))',
            },
            alignItems: 'end',
          }}
        >
          <SelectField
            label="Report period"
            value={period}
            onChange={(e) => {
              setPeriod(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Daily, weekly and monthly</option>
            {(Object.keys(periodWords) as (keyof typeof periodWords)[]).map((k) => (
              <option key={k} value={k}>
                {periodWords[k]}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="File type"
            value={format}
            onChange={(e) => {
              setFormat(e.target.value);
              setPage(1);
            }}
          >
            <option value="">PDF, CSV and Excel</option>
            {(Object.keys(formatWords) as (keyof typeof formatWords)[]).map((k) => (
              <option key={k} value={k}>
                {formatWords[k]}
              </option>
            ))}
          </SelectField>
          <BranchScope />
        </Box>
      </Card>
      <ApiProblem error={download.error} at={download.submittedAt} />
      <DataTable
        caption="Stored reports"
        columns={columns}
        rows={data ? rowsOf(data) : []}
        rowKey={(r) => String(r.id)}
        state={list.isPending ? 'loading' : list.isError && !data ? 'error' : 'ready'}
        errorMessage={list.isError ? 'The stored reports could not be loaded.' : undefined}
        onRetry={() => void list.refetch()}
        empty={
          <EmptyState
            title="No stored reports"
            description="The scheduler stores one after each day, week and month."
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
    </Box>
  );
}

/** Reports: the Sales and Stock tabs the account is allowed (the API says which in /me), each built on demand by the server. */
export function ReportsPage() {
  const perms = useCurrentMe().permissions;
  const options = [
    ...(perms.includes('reports.sales') ? [{ value: 'sales' as Kind, label: 'Sales' }] : []),
    ...(perms.includes('reports.stock') ? [{ value: 'stock' as Kind, label: 'Stock' }] : []),
    ...(perms.includes('reports.sales')
      ? [{ value: 'history' as View, label: 'Stored reports' }]
      : []),
  ] as { value: View; label: string }[];
  const [kind, setKind] = useState<View | undefined>();
  if (options.length === 0) return <Forbidden />;
  const current = options.find((o) => o.value === kind)?.value ?? options[0].value;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader
        title="Reports"
        subtitle="Sales and stock for a period, built by the server for the places you may see."
      />
      {options.length > 1 && (
        <SegmentedControl
          label="Report type"
          value={current}
          onValueChange={setKind}
          options={options}
        />
      )}
      {current === 'history' ? <HistoryPanel /> : <ReportPanel key={current} kind={current} />}
    </Box>
  );
}
