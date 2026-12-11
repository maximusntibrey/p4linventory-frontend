import { useState } from 'react';
import Box from '@mui/material/Box';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileCheck, Info, Upload, Save } from 'components/icons';
import { api, rowsOf } from '../../api';
import type { components } from '../../api';
import { useIdempotencyKey, useSingleFlight } from '../../api/idempotency';
import { useCurrentMe } from '../../auth/guards';
import { ApiProblem } from '../../components/ApiProblem';
import { ResultCard } from '../../components/focus';
import { ImportColumns } from './ImportColumns';
import {
  Button,
  Card,
  DataTable,
  PageHeader,
  SelectField,
  TextField,
  LinkButton,
} from '../../components/ui';
import type { Column } from '../../components/ui';

type S = components['schemas'];

/** Said before anyone confirms, as agreed with the owner (2026-11-24). */
function Warning() {
  return (
    <Box
      component="p"
      sx={{
        m: 0,
        display: 'flex',
        alignItems: 'flex-start',
        gap: 1,
        borderRadius: 1,
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: 'grey.100',
        p: 1.5,
      }}
    >
      <Info aria-hidden="true" size={20} />
      <span>
        New items are created as <strong>Draft</strong>. Rows that repeat an item are left out and
        listed. Nothing is imported until you confirm.
      </span>
    </Box>
  );
}

type Review = S['ItemImportReview'];
type FixRow = S['ImportFixRow'];

function Counts({ rows }: { rows: [string, number][] }) {
  return (
    <Box
      component="dl"
      sx={{
        m: 0,
        display: 'grid',
        gridTemplateColumns: { xs: 'repeat(1, minmax(0, 1fr))', sm: 'repeat(2, minmax(0, 1fr))' },
        gap: 0.5,
      }}
    >
      {rows.map(([k, v]) => (
        <Box key={k} sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}>
          <Box component="dt" sx={{ color: 'text.secondary' }}>
            {k}
          </Box>
          <Box component="dd" sx={{ m: 0 }}>
            <strong>{v}</strong>
          </Box>
        </Box>
      ))}
    </Box>
  );
}

/** Name and Brand (B18.1) come first in every review table, so a row is recognised by what it is. */
const nameColumns = <T extends S['ImportReviewRow']>(): Column<T>[] => [
  { id: 'row', header: 'Row', cell: (r) => r.row },
  { id: 'name', header: 'Name', cell: (r) => r.cells.name || '—' },
  { id: 'brand', header: 'Brand', cell: (r) => r.cells.brand || '—' },
];

const readyColumns: Column<S['ImportReviewRow']>[] = [
  ...nameColumns<S['ImportReviewRow']>(),
  { id: 'what', header: 'SKU or category', cell: (r) => r.cells.sku || r.cells.category || '—' },
  { id: 'qty', header: 'Opening quantity', align: 'right', cell: (r) => r.cells.opening_quantity },
];

const duplicateColumns: Column<S['ImportDuplicateRow']>[] = [
  ...nameColumns<S['ImportDuplicateRow']>(),
  { id: 'what', header: 'SKU or category', cell: (r) => r.cells.sku || r.cells.category || '—' },
  { id: 'reason', header: 'Why left out', cell: (r) => r.reason },
  {
    id: 'same',
    header: 'Same as',
    cell: (r) => (r.of_sku ? `Existing item ${r.of_sku}` : r.of_row ? `Row ${r.of_row}` : '—'),
  },
];

/** A readable name for a CSV column key (attribute keys too): `unit_cost` becomes "Unit cost". */
const fieldLabel = (key: string) => {
  const words = key.replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** True while a to-fix row still has an empty cell in a column the server complained about. */
const hasEmptyFlaggedCell = (row: FixRow, cells: Record<string, string>) =>
  row.errors.some((e) => e.field && !(cells[e.field] ?? '').trim());

/** One row to fix: every column as a labelled field, the server's message under the field it names. */
function FixRowEditor({
  row,
  cells,
  onChange,
}: {
  row: FixRow;
  cells: Record<string, string>;
  onChange: (field: string, value: string) => void;
}) {
  const columns = [
    ...new Set([...Object.keys(row.cells), ...row.errors.map((e) => e.field)]),
  ].filter(Boolean);
  const whole = row.errors.filter((e) => !e.field);
  return (
    <Box
      component="fieldset"
      sx={{
        m: 0,
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: 1.5,
        borderRadius: 1,
        border: '1px solid',
        borderColor: 'divider',
        p: 1.5,
      }}
    >
      <Box component="legend" sx={{ px: 0.5 }}>
        <strong>Row {row.row}</strong>
      </Box>
      {whole.map((e, i) => (
        <Box key={i} component="p" role="alert" sx={{ m: 0, color: 'error.main' }}>
          <strong>{e.message}</strong>
        </Box>
      ))}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' },
          gap: 1.5,
        }}
      >
        {columns.map((col) => (
          <TextField
            key={col}
            label={`${fieldLabel(col)}, row ${row.row}`}
            autoComplete="off"
            value={cells[col] ?? ''}
            error={row.errors.find((e) => e.field === col)?.message}
            onChange={(e) => onChange(col, e.target.value)}
          />
        ))}
      </Box>
    </Box>
  );
}

/**
 * Items and opening quantities from a CSV (CR10). Step 1 reviews the file and writes nothing: duplicates are
 * listed, incomplete rows can be filled in here. Step 2 sends every row to import; the server checks it all
 * again and imports all or nothing.
 */
export function ImportPage() {
  const me = useCurrentMe();
  const qc = useQueryClient();
  const reviewKeys = useIdempotencyKey();
  const confirmKeys = useIdempotencyKey();
  const flight = useSingleFlight();
  const [file, setFile] = useState<File | null>(null);
  const [location, setLocation] = useState('');
  const [review, setReview] = useState<Review | null>(null);
  const [edits, setEdits] = useState<Record<number, Record<string, string>>>({});
  const [done, setDone] = useState<S['ItemImportConfirmReport'] | null>(null);
  const [notImported, setNotImported] = useState(false);
  const [fileError, setFileError] = useState<string>();
  // Changing the key gives a fresh, empty file input (a file input cannot be cleared from state).
  const [inputKey, setInputKey] = useState(0);
  // The API says who works across all locations; those users must name the location.
  const chooseLocation = me.all_branches;
  const locations = useQuery({
    enabled: chooseLocation,
    queryKey: ['import', 'locations'],
    queryFn: () => api('get', '/api/v1/locations/', { query: { is_active: true, page_size: 100 } }),
  });

  const show = (r: Review) => {
    setReview(r);
    setEdits(Object.fromEntries(r.to_fix.map((f) => [f.row, { ...f.cells }])));
  };
  const check = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('file', file!);
      if (location) form.append('location_id', location);
      return api('post', '/api/v1/item-imports/review/', {
        body: form,
        idempotencyKey: reviewKeys.forAction(
          `${file!.name}:${file!.size}:${file!.lastModified}:${location}`,
        ),
      });
    },
    onSuccess: (r) => {
      reviewKeys.done();
      setNotImported(false);
      show(r);
    },
  });
  const rowsToSend = review
    ? [
        ...review.ready.map((r) => ({ row: r.row, cells: r.cells })),
        ...review.to_fix.map((f) => ({ row: f.row, cells: edits[f.row] ?? f.cells })),
      ]
    : [];
  const incomplete = review
    ? review.to_fix.some((f) => hasEmptyFlaggedCell(f, edits[f.row] ?? f.cells))
    : false;
  const confirm = useMutation({
    mutationFn: () =>
      api('post', '/api/v1/item-imports/confirm/', {
        body: {
          rows: rowsToSend,
          ...(location ? { location_id: Number(location) } : {}),
          ...(file ? { file_name: file.name } : {}),
        },
        idempotencyKey: confirmKeys.forAction(JSON.stringify(rowsToSend) + location),
      }),
    onSuccess: async (r) => {
      confirmKeys.done();
      if (r.committed) {
        setDone(r);
        await qc.invalidateQueries({ queryKey: ['items'] });
        await qc.invalidateQueries({ queryKey: ['stock'] });
      } else {
        setNotImported(true);
        show(r);
      }
    },
  });
  const again = () => {
    setFile(null);
    setInputKey((k) => k + 1);
    setReview(null);
    setEdits({});
    setDone(null);
    setNotImported(false);
    setFileError(undefined);
    check.reset();
    confirm.reset();
  };
  const reset = () => {
    setReview(null);
    setNotImported(false);
    check.reset();
    confirm.reset();
  };

  if (done) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <PageHeader title="Import from CSV" />
        <ResultCard>
          <Box component="p" sx={{ m: 0, fontSize: '1.125rem', fontWeight: 600 }}>
            Import {done.batch_reference} is done. {done.imported}{' '}
            {done.imported === 1 ? 'row was' : 'rows were'} imported.
          </Box>
          <Counts
            rows={[
              ['Rows imported', done.imported],
              ['New items (created as Draft)', done.items_created],
              ['Existing items (reused)', done.items_existing],
              ['Opening quantity in total', done.opening_quantity_total],
              ['Rows left out as duplicates', done.duplicates.length],
            ]}
          />
        </ResultCard>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <Button icon={Upload} onClick={again}>
            Import another file
          </Button>
          <LinkButton to="/items" variant="secondary">
            Back to items
          </LinkButton>
        </Box>
      </Box>
    );
  }

  const nothingToImport = review !== null && review.ready.length + review.to_fix.length === 0;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader title="Import from CSV" />
      <Warning />
      <ImportColumns />
      <ApiProblem error={check.error} at={check.submittedAt} />
      <Card sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Box component="h2" sx={{ fontSize: '1.875rem' }}>
          1. Choose the file
        </Box>
        <TextField
          key={inputKey}
          label="CSV file"
          type="file"
          accept=".csv,text/csv"
          hint="UTF-8, up to 2 MB and 5000 rows. Columns the file lacks (such as opening_quantity or unit_cost) can be filled in after the check; see the columns above."
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            reset();
            setFileError(undefined);
          }}
          error={fileError}
        />
        {chooseLocation && (
          <SelectField
            label="Location"
            value={location}
            onChange={(e) => {
              setLocation(e.target.value);
              reset();
            }}
          >
            <option value="">Choose a location</option>
            {(locations.data ? rowsOf(locations.data) : []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </SelectField>
        )}
        <Button
          icon={FileCheck}
          disabled={check.isPending}
          sx={{ width: { xs: '100%', sm: 'auto' }, alignSelf: { sm: 'flex-start' } }}
          onClick={() => {
            if (!file) {
              setFileError('Choose a CSV file first.');
              return;
            }
            setFileError(undefined);
            if (flight.start()) check.mutate(undefined, { onSettled: flight.end });
          }}
        >
          {check.isPending ? 'Checking…' : 'Check the file'}
        </Button>
      </Card>

      {review && (
        <Card sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Box component="h2" sx={{ fontSize: '1.875rem' }}>
            2. Review
          </Box>
          <Box component="p" role="status" sx={{ m: 0, fontWeight: 600 }}>
            {notImported
              ? 'Nothing was imported. Fix the rows below and confirm again.'
              : review.to_fix.length > 0
                ? `${review.to_fix.length} ${review.to_fix.length === 1 ? 'row needs' : 'rows need'} fixing. Nothing has been saved yet.`
                : 'Nothing needs fixing. Nothing has been saved yet.'}
          </Box>
          {review.ignored_columns.length > 0 && (
            <Box
              role="status"
              aria-labelledby="ignored-h"
              sx={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 1,
                borderRadius: 1,
                border: '1px solid',
                borderColor: 'divider',
                bgcolor: 'grey.100',
                p: 1.5,
              }}
            >
              <Info aria-hidden="true" size={20} />
              <Box>
                <Box component="p" id="ignored-h" sx={{ m: 0 }}>
                  <strong>
                    {review.ignored_columns.length === 1
                      ? '1 column was ignored'
                      : `${review.ignored_columns.length} columns were ignored`}
                  </strong>{' '}
                  because the import does not know them. They will not be imported.
                </Box>
                <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
                  {review.ignored_columns.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </Box>
              </Box>
            </Box>
          )}
          <Counts
            rows={[
              ['Rows in the file', review.rows],
              ['Ready to import', review.ready.length],
              ['To fix', review.to_fix.length],
              ['Left out as duplicates', review.duplicates.length],
            ]}
          />
          {review.ready.length > 0 && (
            <Box component="section" aria-labelledby="ready-h" sx={{ display: 'grid', gap: 1 }}>
              <Box component="h3" id="ready-h" sx={{ typography: 'h4' }}>
                Rows ready to import
              </Box>
              <DataTable
                caption="Rows ready to import"
                columns={readyColumns}
                rows={review.ready}
                rowKey={(r) => String(r.row)}
                stickyHeader={false}
              />
            </Box>
          )}
          {review.duplicates.length > 0 && (
            <Box component="section" aria-labelledby="dup-h" sx={{ display: 'grid', gap: 1 }}>
              <Box component="h3" id="dup-h" sx={{ typography: 'h4' }}>
                Left out as duplicates
              </Box>
              <DataTable
                caption="Duplicate rows left out"
                columns={duplicateColumns}
                rows={review.duplicates}
                rowKey={(r) => String(r.row)}
                stickyHeader={false}
              />
            </Box>
          )}
          {review.to_fix.length > 0 && (
            <Box component="section" aria-labelledby="fix-h" sx={{ display: 'grid', gap: 1.5 }}>
              <Box component="h3" id="fix-h" sx={{ typography: 'h4' }}>
                Rows to fix
              </Box>
              {review.to_fix.map((f) => (
                <FixRowEditor
                  key={f.row}
                  row={f}
                  cells={edits[f.row] ?? f.cells}
                  onChange={(field, value) =>
                    setEdits((prev) => ({
                      ...prev,
                      [f.row]: { ...(prev[f.row] ?? f.cells), [field]: value },
                    }))
                  }
                />
              ))}
            </Box>
          )}
          <ApiProblem error={confirm.error} at={confirm.submittedAt} />
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            <Button
              icon={Save}
              disabled={confirm.isPending || nothingToImport || incomplete}
              onClick={() => flight.start() && confirm.mutate(undefined, { onSettled: flight.end })}
            >
              {confirm.isPending ? 'Importing…' : 'Confirm and import'}
            </Button>
            <Button variant="secondary" onClick={again} disabled={confirm.isPending}>
              Cancel
            </Button>
          </Box>
          {incomplete && (
            <Box component="p" sx={{ m: 0 }}>
              Fill in the empty fields marked above to confirm.
            </Box>
          )}
          {nothingToImport && (
            <Box component="p" sx={{ m: 0 }}>
              There is nothing left to import: every row repeats an item.
            </Box>
          )}
        </Card>
      )}
    </Box>
  );
}
