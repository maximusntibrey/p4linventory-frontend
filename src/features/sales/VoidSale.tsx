import { useState } from 'react';
import Box from '@mui/material/Box';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Ban } from 'components/icons';
import { api } from '../../api';
import type { components } from '../../api';
import { useIdempotencyKey, useSingleFlight } from '../../api/idempotency';
import { ApiProblem } from '../../components/ApiProblem';
import { ConfirmPanel } from '../../components/ConfirmPanel';
import { SuccessNotice } from '../../components/focus';
import { Button, TextField } from '../../components/ui';

type Sale = components['schemas']['Sale'];

/**
 * Void (cancel) one completed sale from its detail page: a reason is required, the server decides who may
 * (403 or 404 otherwise) and issues the credit note, which then shows below as a receipt of its own.
 */
export function VoidSale({ sale }: { sale: Sale }) {
  const qc = useQueryClient();
  const keys = useIdempotencyKey();
  const flight = useSingleFlight();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string>();
  const [done, setDone] = useState<{ at: number; creditNote: string | null } | null>(null);
  const cancel = useMutation({
    mutationFn: (r: string) =>
      api('post', '/api/v1/sales/{id}/cancel/', {
        path: { id: sale.id },
        body: { reason: r },
        idempotencyKey: keys.forAction(`${sale.id}:${r}`),
      }),
    onSuccess: async (updated) => {
      keys.done();
      setDone({ at: Date.now(), creditNote: updated.credit_note_number });
      setOpen(false);
      setReason('');
      await qc.invalidateQueries({ queryKey: ['sales'] });
      await qc.invalidateQueries({ queryKey: ['stock'] });
    },
  });
  const close = () => {
    setOpen(false);
    setReason('');
    setReasonError(undefined);
    cancel.reset();
  };
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }} data-no-print>
      {done && (
        <SuccessNotice key={done.at}>
          {`Sale ${sale.reference} is cancelled.${done.creditNote ? ` Credit note ${done.creditNote} was issued.` : ''}`}
        </SuccessNotice>
      )}
      {sale.status === 'completed' && !open && (
        <Box>
          <Button
            variant="danger"
            icon={Ban}
            aria-expanded={false}
            onClick={() => {
              cancel.reset();
              setDone(null);
              setOpen(true);
            }}
          >
            Cancel this sale
          </Button>
        </Box>
      )}
      {!open && <ApiProblem error={cancel.error} at={cancel.submittedAt} />}
      {open && (
        <>
          <ApiProblem error={cancel.error} at={cancel.submittedAt} />
          <ConfirmPanel
            title={`Cancel sale ${sale.reference}? The stock goes back, a credit note is issued and the sale stays on record as Cancelled.`}
            confirmLabel="Cancel this sale"
            pending={cancel.isPending}
            onConfirm={() => {
              if (!reason.trim()) {
                setReasonError('Give a reason for cancelling.');
                return;
              }
              setReasonError(undefined);
              if (flight.start()) cancel.mutate(reason.trim(), { onSettled: flight.end });
            }}
            onCancel={close}
          >
            <TextField
              label="Reason"
              value={reason}
              maxLength={1000}
              autoComplete="off"
              onChange={(e) => setReason(e.target.value)}
              error={reasonError}
            />
          </ConfirmPanel>
        </>
      )}
    </Box>
  );
}
