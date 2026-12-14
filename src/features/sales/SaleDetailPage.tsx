import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { ListChecks } from 'components/icons';
import { api } from '../../api';
import { useCurrentMe } from '../../auth/guards';
import { QueryGate } from '../../components/QueryGate';
import { DataTable, LinkButton, PageHeader, StatusWord } from '../../components/ui';
import type { Column } from '../../components/ui';
import type { components } from '../../api';
import { formatAccra } from '../../lib/time';
import { ghs } from '../items/labels';
import { paymentLabel, saleStatusLabels } from './labels';
import { VoidSale } from './VoidSale';
import { EReceipt } from './EReceipt';
import { readReceipt, servedBy } from './receiptSnapshot';

type Sale = components['schemas']['Sale'];
type Line = Sale['lines'][number];

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25 }}>
    <Typography variant="body2" component="dt" sx={{ color: 'text.secondary' }}>
      {label}
    </Typography>
    <Typography variant="subtitle1" component="dd" sx={{ m: 0 }}>
      {children}
    </Typography>
  </Box>
);

/** One sale in full: who, where, when, the customer, every line, the total, the cancellation and the receipts with their PDF. */
export function SaleDetailPage() {
  const { id } = useParams();
  const me = useCurrentMe();
  const canDownload = me.permissions.includes('receipts.download');
  const canCancel = me.permissions.includes('sales.cancel');
  const sale = useQuery({
    queryKey: ['sales', 'detail', id],
    queryFn: () => api('get', '/api/v1/sales/{id}/', { path: { id: Number(id) } }),
  });
  const hasReceipt = Boolean(sale.data?.receipt_number || sale.data?.credit_note_number);
  const receipts = useQuery({
    enabled: hasReceipt,
    queryKey: ['sales', 'receipts', id],
    queryFn: () => api('get', '/api/v1/sales/{id}/receipts/', { path: { id: Number(id) } }),
  });
  const columns: Column<Line>[] = [
    { id: 'item', header: 'Item', cell: (l) => l.item_name },
    { id: 'sku', header: 'SKU', cell: (l) => l.sku },
    { id: 'qty', header: 'Qty', align: 'right', cell: (l) => l.quantity },
    { id: 'price', header: 'Unit price', align: 'right', cell: (l) => ghs(l.unit_price) },
    { id: 'total', header: 'Line total', align: 'right', cell: (l) => ghs(l.line_total) },
  ];
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader
        title={sale.data ? `Sale ${sale.data.reference}` : 'Sale'}
        actions={
          <LinkButton to="/sales" icon={ListChecks} variant="secondary">
            Sales list
          </LinkButton>
        }
      />
      <QueryGate query={sale}>
        {(s) => (
          <>
            <Box
              component="dl"
              sx={{
                m: 0,
                display: 'grid',
                gap: 2,
                gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', md: 'repeat(3, 1fr)' },
              }}
            >
              <Field label="Status">
                {s.status === 'completed' || s.status === 'cancelled' ? (
                  <StatusWord status={s.status} />
                ) : (
                  saleStatusLabels[s.status]
                )}
              </Field>
              <Field label="Branch">{s.location.name}</Field>
              <Field label="Sold">{formatAccra(s.sold_at)}</Field>
              <Field label="Sold by">
                {servedBy(
                  s.staff,
                  receipts.data?.map(readReceipt).find((r) => r.staffName)?.staffName,
                )}
              </Field>
              <Field label="Payment">{paymentLabel(s.payment_method)}</Field>
              <Field label="Total">{ghs(s.total)}</Field>
              <Field label="Customer">
                {s.customer
                  ? // Contact details the API leaves out (or masks) are simply not shown.
                    [s.customer.name, s.customer.phone, s.customer.email]
                      .filter(Boolean)
                      .join(' · ')
                  : 'Not recorded'}
              </Field>
            </Box>
            {canCancel && <VoidSale sale={s} />}
            {s.cancellation && (
              <Box component="p" role="note" sx={{ m: 0 }}>
                Cancelled by {s.cancellation.cancelled_by} on{' '}
                {formatAccra(s.cancellation.cancelled_at)}. Reason: {s.cancellation.reason}
              </Box>
            )}
            {!hasReceipt && (
              <DataTable
                caption="Items sold"
                columns={columns}
                rows={s.lines}
                rowKey={(l) => String(l.id)}
                state="ready"
              />
            )}
            <Box
              component="section"
              aria-label="Receipts"
              sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}
            >
              <Typography variant="h4" component="h2" sx={{ m: 0 }}>
                Receipts
              </Typography>
              {!s.receipt_number && !s.credit_note_number ? (
                <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
                  No receipt was issued for this sale (it was recorded before receipts existed).
                </Box>
              ) : (
                <QueryGate query={receipts} inline>
                  {(list) => (
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {[...list].reverse().map((r) => (
                        <EReceipt
                          key={r.number}
                          receipt={readReceipt(r)}
                          canDownload={canDownload}
                          canShare={canDownload}
                          customerEmail={s.customer?.email}
                        />
                      ))}
                    </Box>
                  )}
                </QueryGate>
              )}
            </Box>
          </>
        )}
      </QueryGate>
    </Box>
  );
}
