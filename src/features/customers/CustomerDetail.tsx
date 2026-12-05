import { useState } from 'react';
import Box from '@mui/material/Box';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { ArrowLeft, Pencil, Save } from 'components/icons';
import { api, ApiError } from '../../api';
import type { components } from '../../api';
import { useIdempotencyKey } from '../../api/idempotency';
import { useCurrentMe } from '../../auth/guards';
import { ApiProblem } from '../../components/ApiProblem';
import { SuccessNotice } from '../../components/focus';
import { QueryGate } from '../../components/QueryGate';
import { Button, Card, LinkButton, PageHeader, StatusWord, TextField } from '../../components/ui';
import { ghs } from '../items/labels';
import { paymentLabel, saleStatusLabels } from '../sales/labels';

type S = components['schemas'];
type History = S['CustomerSalesHistory'];
type Values = { name: string; email: string };

const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { dateStyle: 'medium' }) : 'None yet';

function EditForm({
  customer,
  onDone,
}: {
  customer: S['Customer'];
  onDone: (saved: boolean) => void;
}) {
  const qc = useQueryClient();
  const keys = useIdempotencyKey();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<Values>({ defaultValues: { name: customer.name, email: customer.email } });
  const save = useMutation({
    mutationFn: (v: Values) => {
      const body = { name: v.name.trim(), email: v.email.trim() };
      return api('patch', '/api/v1/customers/{id}/', {
        path: { id: customer.id },
        body,
        idempotencyKey: keys.forAction(JSON.stringify(body)),
      });
    },
    onSuccess: async () => {
      keys.done();
      await qc.invalidateQueries({ queryKey: ['customers'] });
      onDone(true);
    },
  });
  const server = save.error instanceof ApiError ? save.error : undefined;
  return (
    <Card>
      <Box component="h2" sx={{ typography: 'h4' }}>
        Edit customer
      </Box>
      <ApiProblem error={save.error} at={save.submittedAt} />
      <Box
        component="form"
        noValidate
        sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}
        onSubmit={(e) => void handleSubmit((v) => save.mutate(v))(e)}
      >
        <TextField
          label="Name"
          autoComplete="off"
          error={errors.name?.message ?? server?.fieldError('name')}
          {...register('name', { required: 'Enter the customer name.' })}
        />
        <TextField
          label="Email"
          type="email"
          autoComplete="off"
          hint="The phone number is the customer's identity and cannot be changed."
          error={server?.fieldError('email')}
          {...register('email')}
        />
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <Button type="submit" icon={Save} disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save customer'}
          </Button>
          <Button variant="secondary" onClick={() => onDone(false)} disabled={save.isPending}>
            Cancel
          </Button>
        </Box>
      </Box>
    </Card>
  );
}

function Fact({ label, value }: { label: string; value: string | number }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column' }}>
      <Box component="dt" sx={{ color: 'text.secondary', typography: 'body2' }}>
        {label}
      </Box>
      <Box component="dd" sx={{ m: 0, typography: 'subtitle1', overflowWrap: 'anywhere' }}>
        {value}
      </Box>
    </Box>
  );
}

function Detail({ data, canEdit }: { data: History; canEdit: boolean }) {
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string>();
  const { customer: c, summary: s, sales } = data;
  const canOpenSale = useCurrentMe().permissions.includes('sales.record');
  return (
    <>
      <PageHeader
        title={c.name}
        subtitle={c.reference}
        actions={
          canEdit && !editing ? (
            <Button variant="secondary" icon={Pencil} onClick={() => setEditing(true)}>
              Edit customer
            </Button>
          ) : undefined
        }
      />
      {notice && <SuccessNotice>{notice}</SuccessNotice>}
      {editing ? (
        <EditForm
          customer={c}
          onDone={(saved) => {
            setEditing(false);
            if (saved) setNotice('Customer saved.');
          }}
        />
      ) : (
        <Card>
          <Box component="h2" sx={{ typography: 'h4' }}>
            Contact details
          </Box>
          <Box component="dl" sx={{ m: 0, display: 'grid', gap: 1.5 }}>
            <Fact label="Phone" value={c.phone} />
            <Fact label="Email" value={c.email || 'None'} />
          </Box>
        </Card>
      )}
      <Card>
        <Box component="h2" sx={{ typography: 'h4' }}>
          Summary
        </Box>
        <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
          Completed sales you are allowed to see. Cancelled sales are not counted.
        </Box>
        <Box
          component="dl"
          sx={{ m: 0, display: 'grid', gap: 1.5, gridTemplateColumns: { sm: 'repeat(3, 1fr)' } }}
        >
          <Fact label="Sales" value={s.sales_count} />
          <Fact label="Lifetime spend" value={ghs(s.lifetime_spend)} />
          <Fact label="Average sale" value={ghs(s.average_sale)} />
          <Fact label="First purchase" value={day(s.first_purchase_at)} />
          <Fact label="Last purchase" value={day(s.last_purchase_at)} />
          <Fact
            label="Branches used"
            value={s.branches_used.length ? s.branches_used.join(', ') : 'None yet'}
          />
        </Box>
      </Card>
      <Card>
        <Box component="h2" sx={{ typography: 'h4' }}>
          Sales history
        </Box>
        {sales.length === 0 ? (
          <Box component="p" sx={{ m: 0 }}>
            No sales to show for this customer.
          </Box>
        ) : (
          <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gap: 1.5 }}>
            {sales.map((sale) => (
              <Box
                component="li"
                key={sale.id}
                sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5 }}
              >
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
                  <Box component="span" sx={{ typography: 'subtitle1' }}>
                    {sale.reference}
                  </Box>
                  <StatusWord
                    status={sale.status === 'completed' ? 'completed' : 'cancelled'}
                    label={saleStatusLabels[sale.status]}
                  />
                  {canOpenSale && (
                    <LinkButton
                      to={`/sales/${sale.id}`}
                      variant="secondary"
                      aria-label={`View sale ${sale.reference} and its receipt`}
                    >
                      View sale and receipt
                    </LinkButton>
                  )}
                </Box>
                <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
                  {day(sale.sold_at)} · {sale.branch_name} · {paymentLabel(sale.payment_method)} ·{' '}
                  {ghs(sale.total)}
                </Box>
                <Box component="ul" sx={{ m: 0, pl: 2 }}>
                  {sale.lines.map((l) => (
                    <li key={l.item_id}>
                      {l.quantity} × {l.item_name} ({l.sku}) at {ghs(l.unit_price)}
                    </li>
                  ))}
                </Box>
              </Box>
            ))}
          </Box>
        )}
      </Card>
    </>
  );
}

/** One customer, their summary and sales. Scope (own branch or everything) and editing rights are the server's call. */
export function CustomerDetail() {
  const id = Number(useParams().id);
  const canEdit = useCurrentMe().permissions.includes('customers.edit');
  const history = useQuery({
    queryKey: ['customers', 'history', id],
    queryFn: () => api('get', '/api/v1/customers/{id}/sales/', { path: { id } }),
    retry: false,
  });
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <QueryGate query={history}>{(data) => <Detail data={data} canEdit={canEdit} />}</QueryGate>
      <Box
        component={Link}
        to="/customers"
        sx={{
          display: 'inline-flex',
          minHeight: 44,
          alignItems: 'center',
          gap: 1,
          alignSelf: 'flex-start',
          color: 'text.primary',
          textDecoration: 'underline',
        }}
      >
        <ArrowLeft size={18} aria-hidden="true" />
        Back to customers
      </Box>
    </Box>
  );
}
