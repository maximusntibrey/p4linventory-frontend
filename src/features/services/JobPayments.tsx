import { useState } from 'react';
import type { FormEvent } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Download } from 'components/icons';
import { api, apiFile, rowsOf, saveBlob } from '../../api';
import type { components } from '../../api';
import { ApiProblem } from '../../components/ApiProblem';
import { ConfirmPanel } from '../../components/ConfirmPanel';
import { describeError } from '../../components/ErrorSummary';
import { SuccessNotice } from '../../components/focus';
import {
  Button,
  Card,
  DataTable,
  Drawer,
  EmptyState,
  SelectField,
  TextField,
} from '../../components/ui';
import type { Column } from '../../components/ui';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { paymentCodes, paymentLabel } from '../sales/labels';
import { ActionProblem, fieldError } from './ActionProblem';
import { entryWords, ghs, paymentKindWords, when } from './labels';
import { jobKey, useJobAction } from './useJobAction';

type S = components['schemas'];
type Job = S['ServiceJobDetail'];
type Payment = S['ServicePayment'];

/** Download one PDF the server drew from its frozen snapshot. Nothing is rebuilt here. */
export function PdfButton({
  path,
  filename,
  label,
  ariaLabel,
}: {
  path: string;
  filename: string;
  label: string;
  ariaLabel?: string;
}) {
  const get = useMutation({
    mutationFn: () => apiFile(path, filename),
    onSuccess: saveBlob,
  });
  return (
    <Box sx={{ display: 'grid', gap: 1, justifyItems: 'start' }}>
      <Button
        variant="secondary"
        icon={Download}
        aria-label={ariaLabel}
        loading={get.isPending}
        onClick={() => get.mutate()}
      >
        {label}
      </Button>
      <ApiProblem error={get.error} at={get.submittedAt} />
    </Box>
  );
}

function RecordForm({ job }: { job: Job }) {
  const [kind, setKind] = useState<S['ServicePaymentKind']>('deposit');
  const [method, setMethod] = useState<S['PaymentMethodCode']>('cash');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');
  const [done, setDone] = useState('');
  // A refund waits for a second, explicit step. The snapshot ties it to what was shown.
  const [asked, setAsked] = useState('');
  const snapshot = `${kind}|${method}|${amount.trim()}`;
  const confirming = kind === 'refund' && asked === snapshot;
  const record = useJobAction(
    job.id,
    (body: S['ServicePaymentInput'], idempotencyKey) =>
      api('post', '/api/v1/service-jobs/{id}/payments/', {
        path: { id: job.id },
        body,
        idempotencyKey,
      }),
    (entry) => {
      setDone(`${entry.receipt_number} recorded: ${ghs(entry.amount)}.`);
      setAmount('');
      setReference('');
      setReason('');
      setAsked('');
    },
  );
  const err = (f: string) => fieldError(record.error, f);
  return (
    <Box
      component="form"
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        setDone('');
        if (kind === 'refund' && !confirming) {
          setAsked(snapshot);
          return;
        }
        record.submit({
          kind,
          payment_method: method,
          amount: amount.trim(),
          ...(reference.trim() && { reference: reference.trim() }),
          ...(reason.trim() && { reason: reason.trim() }),
        });
      }}
      sx={{ display: 'grid', gap: 1.5 }}
    >
      <Typography variant="h3" component="h3">
        Record a payment or refund
      </Typography>
      {done && <SuccessNotice>{done}</SuccessNotice>}
      <ActionProblem error={record.error} at={record.at} jobId={job.id} />
      <SelectField
        label="What is this"
        value={kind}
        onChange={(e) => setKind(e.target.value as S['ServicePaymentKind'])}
        error={err('kind')}
      >
        {(Object.keys(paymentKindWords) as S['ServicePaymentKind'][]).map((k) => (
          <option key={k} value={k}>
            {paymentKindWords[k]}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Payment method"
        value={method}
        onChange={(e) => setMethod(e.target.value as S['PaymentMethodCode'])}
        error={err('payment_method')}
      >
        {paymentCodes.map((c) => (
          <option key={c} value={c}>
            {paymentLabel(c)}
          </option>
        ))}
      </SelectField>
      <TextField
        label="Amount (GHS)"
        inputMode="decimal"
        placeholder="0.00"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        hint="Two decimal places, for example 150.00"
        error={err('amount')}
      />
      <TextField
        label="Reference (optional)"
        hint="For example a mobile money transaction ID"
        value={reference}
        onChange={(e) => setReference(e.target.value)}
        maxLength={80}
      />
      <TextField
        label={kind === 'refund' ? 'Reason for the refund' : 'Reason (optional)'}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={300}
        error={err('reason')}
      />
      {confirming ? (
        <ConfirmPanel
          title={`Refund ${ghs(amount.trim())} by ${paymentLabel(method)}? Money goes back to the customer and the entry stays in the ledger.`}
          confirmLabel="Confirm refund"
          pending={record.pending}
          onConfirm={() => {
            setDone('');
            record.submit({
              kind,
              payment_method: method,
              amount: amount.trim(),
              ...(reference.trim() && { reference: reference.trim() }),
              ...(reason.trim() && { reason: reason.trim() }),
            });
          }}
          onCancel={() => setAsked('')}
        />
      ) : (
        <Box>
          <Button type="submit" loading={record.pending}>
            {kind === 'refund' ? 'Record refund' : 'Record payment'}
          </Button>
        </Box>
      )}
    </Box>
  );
}

function ReverseForm({ job, entry, onClose }: { job: Job; entry: Payment; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const reverse = useJobAction(
    job.id,
    (body: S['ServicePaymentReverse'], idempotencyKey) =>
      api('post', '/api/v1/service-jobs/{id}/payments/{payment_id}/reverse/', {
        path: { id: job.id, payment_id: entry.id },
        body,
        idempotencyKey,
      }),
    onClose,
  );
  return (
    <Box
      component="form"
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        reverse.submit({ reason: reason.trim() });
      }}
      sx={{ display: 'grid', gap: 2 }}
    >
      <ActionProblem error={reverse.error} at={reverse.at} jobId={job.id} />
      <Typography component="p" sx={{ m: 0 }}>
        {`A new reversing entry is added for ${entry.receipt_number} (${ghs(entry.amount)}). The original stays in the ledger.`}
      </Typography>
      <TextField
        label="Reason"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        error={fieldError(reverse.error, 'reason')}
        maxLength={300}
      />
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        <Button type="submit" variant="danger" loading={reverse.pending}>
          Reverse this entry
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </Box>
    </Box>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <Box>
      <Typography component="dt" sx={{ typography: 'body2', color: 'text.secondary' }}>
        {label}
      </Typography>
      <Typography component="dd" sx={{ m: 0, typography: 'h4' }}>
        {ghs(value)}
      </Typography>
    </Box>
  );
}

/** The customer money ledger of the job: figures from the API, the entries, a form to record one, a reversal, and the receipts. */
export function JobPayments({ job }: { job: Job }) {
  const [reversing, setReversing] = useState<Payment | null>(null);
  const list = useQuery({
    queryKey: [...jobKey(job.id), 'payments'],
    queryFn: () =>
      api('get', '/api/v1/service-jobs/{id}/payments/', {
        path: { id: job.id },
        query: { page_size: 100 },
      }),
  });
  const rows = list.data ? rowsOf(list.data) : [];
  const summary = list.data?.summary;
  const columns: Column<Payment>[] = [
    { id: 'receipt', header: 'Receipt', cell: (p) => p.receipt_number },
    {
      id: 'what',
      header: 'What',
      cell: (p) => (
        <Box component="span" sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
          <span>{`${paymentKindWords[p.kind]} (${entryWords[p.entry]})`}</span>
          {p.reversed && <StatusBadge tone="warning">Reversed</StatusBadge>}
          {p.reverses_receipt_number && (
            <Box component="span" sx={{ typography: 'body2', color: 'text.secondary' }}>
              {`Reverses ${p.reverses_receipt_number}`}
            </Box>
          )}
          {p.reason && (
            <Box component="span" sx={{ typography: 'body2', color: 'text.secondary' }}>
              {p.reason}
            </Box>
          )}
        </Box>
      ),
    },
    { id: 'method', header: 'Method', cell: (p) => paymentLabel(p.payment_method) },
    {
      id: 'amount',
      header: 'Amount',
      align: 'right',
      // A minus sign alone is easy to miss, so the direction is also in the "What" column.
      cell: (p) => ghs(p.signed_amount),
    },
    { id: 'when', header: 'When', cell: (p) => `${p.received_by_name}, ${when(p.received_at)}` },
    {
      id: 'actions',
      header: 'Actions',
      cell: (p) => (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <PdfButton
            path={`/api/v1/service-jobs/${job.id}/payments/${p.id}/receipt/`}
            filename={`${p.receipt_number}.pdf`}
            label="Receipt"
            ariaLabel={`Download receipt ${p.receipt_number} (PDF)`}
          />
          {p.entry !== 'reversal' && !p.reversed && (
            <Button
              variant="secondary"
              aria-label={`Reverse ${p.receipt_number}`}
              onClick={() => setReversing(p)}
            >
              Reverse
            </Button>
          )}
        </Box>
      ),
    },
  ];
  return (
    <Card component="section" aria-labelledby="job-payments">
      <Typography variant="h2" component="h2" id="job-payments">
        Payments
      </Typography>
      {summary && (
        <Box
          component="dl"
          sx={{
            m: 0,
            display: 'grid',
            gap: 2,
            gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(4, 1fr)' },
          }}
        >
          <Figure label="Charge" value={summary.charge} />
          <Figure label="Paid so far" value={summary.paid_total} />
          <Figure label="Balance" value={summary.balance} />
          <Figure label="Deposit asked" value={summary.deposit_required} />
        </Box>
      )}
      <DataTable
        caption="Payment ledger"
        columns={columns}
        rows={rows}
        rowKey={(p) => String(p.id)}
        stickyHeader={false}
        state={list.isPending ? 'loading' : list.isError ? 'error' : 'ready'}
        errorMessage={list.isError ? describeError(list.error).title : undefined}
        onRetry={() => void list.refetch()}
        empty={
          <EmptyState
            icon={Download}
            title="No payments yet"
            description="A deposit or payment recorded below appears here with its receipt."
          />
        }
      />
      <RecordForm job={job} />
      <Drawer
        open={reversing !== null}
        onClose={() => setReversing(null)}
        title={reversing ? `Reverse ${reversing.receipt_number}` : 'Reverse'}
      >
        {reversing && (
          <ReverseForm job={job} entry={reversing} onClose={() => setReversing(null)} />
        )}
      </Drawer>
    </Card>
  );
}
