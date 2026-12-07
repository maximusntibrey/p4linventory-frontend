import { useState } from 'react';
import Box from '@mui/material/Box';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, ListChecks, Search, ShoppingCart, Trash2 } from 'components/icons';
import { api, ApiError, rowsOf } from '../../api';
import type { components } from '../../api';
import { useIdempotencyKey, useSingleFlight } from '../../api/idempotency';
import { useCurrentMe } from '../../auth/guards';
import { ApiProblem } from '../../components/ApiProblem';
import { ConfirmPanel } from '../../components/ConfirmPanel';
import { ResultCard } from '../../components/focus';
import { ItemPicker } from '../../components/ItemPicker';
import type { Candidate } from '../../components/ItemPicker';
import { BranchPicker } from '../workingBranch/BranchPicker';
import { ReceiptDownload } from './ReceiptDownload';
import { ghs } from '../items/labels';
import { CONSENT_TEXT, fromCents, paymentCodes, paymentLabel, toCents } from './labels';
import Typography from '@mui/material/Typography';
import {
  Button,
  Card,
  PageHeader,
  SelectField,
  StickyActions,
  TextField,
  LinkButton,
} from '../../components/ui';
import { amountPattern, twoDecimals } from '../../lib/money';

type S = components['schemas'];
type Line = Candidate & {
  quantity: string;
  /** The price per unit as typed. Starts as the maximum the API showed. */
  price: string;
  /** The maximum the API showed (the list price at this branch), null when the item has none yet. */
  max: string | null;
  /** The minimum, present only when the API shows one to this user (never for Front Staff). */
  min: string | null;
  needsMinimum: boolean;
};
type Step = 'items' | 'customer' | 'pay' | 'review';

const steps: Step[] = ['items', 'customer', 'pay', 'review'];
const stepTitle: Record<Step, string> = {
  items: 'Items',
  customer: 'Customer',
  pay: 'Payment',
  review: 'Confirm',
};

/** What a typed price is worth in cents, 0 when it is not a price. */
const priceCents = (l: Line) =>
  amountPattern.test(l.price.trim()) ? toCents(twoDecimals(l.price)) : 0;
const lineCents = (l: Line) =>
  /^[1-9]\d*$/.test(l.quantity.trim()) ? priceCents(l) * Number(l.quantity) : 0;

/**
 * Immediate check of a typed price against the range the API showed. The message never names a bound.
 * Where no minimum is shown (Front Staff) only the format and the maximum can be checked here; the server
 * still decides every price.
 */
const priceProblem = (l: Line): string | undefined => {
  if (l.max === null) return undefined;
  const p = l.price.trim();
  if (!amountPattern.test(p) || priceCents(l) <= 0) return 'Enter a price such as 1250.00.';
  const cents = priceCents(l);
  if ((l.min !== null && cents < toCents(l.min)) || cents > toCents(l.max))
    return 'This price is outside the allowed range.';
  return undefined;
};

const phonePattern = /^\+?[\d\s()-]{9,}$/;
/** The digits to search by: the last nine, so 024…, +233 24… and 233 24… all find the same customer. */
const phoneKey = (v: string) => {
  const digits = v.replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : digits;
};

/** Sell: add items and quantities, pick how the customer pays, confirm. The server prices the sale and refuses overselling. */
export function SellPage() {
  const me = useCurrentMe();
  const canDownloadReceipt = me.permissions.includes('receipts.download');
  const qc = useQueryClient();
  const keys = useIdempotencyKey();
  const flight = useSingleFlight();
  const [step, setStep] = useState<Step>('items');
  const [lines, setLines] = useState<Line[]>([]);
  const [payment, setPayment] = useState('');
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  // Set when the typed phone matched a customer on record: the stored name is used.
  const [found, setFound] = useState<S['Customer'] | null | undefined>(undefined);
  const [looking, setLooking] = useState(false);
  const [lookupError, setLookupError] = useState<{ error: unknown; at: number } | null>(null);
  const [problem, setProblem] = useState<{
    // By item id, so a message stays with its line when another line is removed.
    quantities: Record<number, string | undefined>;
    list?: string;
    payment?: string;
    phone?: string;
    name?: string;
    email?: string;
  } | null>(null);
  // Item ids in the order they were sent: the server names lines by position in that request.
  const [sent, setSent] = useState<number[]>([]);
  const [done, setDone] = useState<S['Sale'] | null>(null);
  const [addError, setAddError] = useState<{ error: unknown; at: number } | null>(null);
  const where = me.working_branch;
  const [changingBranch, setChangingBranch] = useState(false);

  // Only a changed price is sent: an untouched line is priced by the server at the branch maximum.
  const body = (): S['SaleCreate'] => ({
    payment_method: payment,
    customer: {
      name: name.trim(),
      phone: phone.trim(),
      ...(email.trim() !== '' && { email: email.trim() }),
      // The wording is stored with a new customer only; a customer already on record keeps theirs.
      ...(found === undefined || found === null ? { consent_text: CONSENT_TEXT } : {}),
    },
    lines: lines.map((l) => ({
      item_id: l.item_id,
      quantity: Number(l.quantity),
      ...(l.max !== null &&
      l.price.trim() !== twoDecimals(l.max) &&
      amountPattern.test(l.price.trim())
        ? { unit_price: twoDecimals(l.price) }
        : {}),
    })),
  });
  const sell = useMutation({
    mutationFn: (b: S['SaleCreate']) =>
      api('post', '/api/v1/sales/', { body: b, idempotencyKey: keys.forAction(JSON.stringify(b)) }),
    onSuccess: async (sale) => {
      keys.done();
      setDone(sale);
      await qc.invalidateQueries({ queryKey: ['stock'] });
      await qc.invalidateQueries({ queryKey: ['sales'] });
    },
    // A quantity above the stock (409) or a refused line (400 on lines.*) sends you back to the lines with the server's message.
    onError: (e) => {
      if (!(e instanceof ApiError)) return;
      if (
        e.kind === 'conflict' ||
        e.errors.some((x) => x.field?.replace('[', '.').startsWith('lines.'))
      )
        setStep('items');
      else if (e.errors.some((x) => x.field?.startsWith('customer'))) setStep('customer');
    },
  });
  const server = sell.error instanceof ApiError ? sell.error : undefined;

  const findStock = async (q: string): Promise<Candidate[]> =>
    rowsOf(await api('get', '/api/v1/stock/', { query: { q: q || undefined, page_size: 50 } }))
      .filter((r) => r.location_id === where?.id)
      .map((r) => ({
        item_id: r.item_id,
        sku: r.sku,
        name: r.item_name,
        available: r.available,
        note: `${r.available} available`,
      }));
  const add = async (c: Candidate) => {
    try {
      const item = await api('get', '/api/v1/items/{id}/', { path: { id: c.item_id } });
      const max = item.max_price ?? item.selling_price ?? null;
      setLines((ls) =>
        ls.some((l) => l.item_id === c.item_id)
          ? ls
          : [
              ...ls,
              {
                ...c,
                quantity: '1',
                price: max ?? '',
                max,
                min: item.min_price ?? null,
                needsMinimum: item.needs_minimum,
              },
            ],
      );
      setAddError(null);
    } catch (e) {
      setAddError({ error: e, at: Date.now() });
    }
  };
  const reset = () => {
    setStep('items');
    setLines([]);
    setPayment('');
    setPhone('');
    setName('');
    setEmail('');
    setFound(undefined);
    setLookupError(null);
    setProblem(null);
    setDone(null);
    sell.reset();
  };
  // A name is locked to the one on record only when the viewer may not edit customers.
  const nameLocked =
    found !== undefined && found !== null && !me.permissions.includes('customers.edit');
  const lookup = async () => {
    if (!phonePattern.test(phone.trim())) {
      setProblem({ quantities: {}, phone: 'Enter a phone number such as 024 123 4567.' });
      return;
    }
    setLooking(true);
    setLookupError(null);
    try {
      const key = phoneKey(phone);
      const page = await api('get', '/api/v1/customers/', { query: { search: key, limit: 50 } });
      const match = page.results.find((c) => c.phone.replace(/\D/g, '').endsWith(key)) ?? null;
      setFound(match);
      setProblem(null);
      if (match) {
        setName(match.name);
        setEmail(match.email);
      }
    } catch (e) {
      setLookupError({ error: e, at: Date.now() });
    } finally {
      setLooking(false);
    }
  };

  const total = lines.reduce((sum, l) => sum + lineCents(l), 0);
  const unpriced = lines.filter((l) => l.max === null).length;
  const unpricedNote = unpriced > 0 && (
    <Typography variant="subtitle1" component="p" sx={{ m: 0, color: 'error.main' }}>
      {unpriced} {unpriced === 1 ? 'item has' : 'items have'} no price yet, so{' '}
      {unpriced === 1 ? 'it is' : 'they are'} not in this total and cannot be sold.
    </Typography>
  );
  const quantityProblems = () =>
    Object.fromEntries(
      lines.map((l) => [
        l.item_id,
        /^[1-9]\d*$/.test(l.quantity.trim()) ? undefined : 'Enter a whole number, 1 or more.',
      ]),
    );
  const priceError = (l: Line) => {
    const at = sent.indexOf(l.item_id);
    return at >= 0 ? server?.fieldError(`lines.${at}.unit_price`) : undefined;
  };
  const lineError = (l: Line) => {
    const at = sent.indexOf(l.item_id);
    return (
      problem?.quantities[l.item_id] ??
      (at >= 0
        ? (server?.fieldError(`lines.${at}.quantity`) ?? server?.fieldError(`lines.${at}.item_id`))
        : undefined)
    );
  };

  // A Super Admin works in the branch picked here; nobody sells without one. Changing it is always possible.
  if (!where || changingBranch) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <PageHeader title="Sell" />
        <Box component="p" sx={{ m: 0 }}>
          Choose the branch you are selling at.
        </Box>
        <BranchPicker
          onCancel={where ? () => setChangingBranch(false) : undefined}
          onDone={() => setChangingBranch(false)}
        />
      </Box>
    );
  }

  if (done) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <PageHeader title="Sell" />
        <ResultCard>
          <Typography variant="body1" sx={{ m: 0 }}>
            Sale {done.reference} is recorded.
          </Typography>
          {done.receipt_number && (
            <Box component="p" sx={{ m: 0 }}>
              Receipt <strong>{done.receipt_number}</strong>
            </Box>
          )}
          {done.customer && (
            <Box component="p" sx={{ m: 0 }}>
              Customer: {done.customer.name}
            </Box>
          )}
          <Box component="p" sx={{ m: 0 }}>
            Total <strong>{ghs(done.total)}</strong> · {paymentLabel(done.payment_method)}
          </Box>
          <Box component="ul" sx={{ m: 0, listStyle: 'none', p: 0 }}>
            {done.lines.map((l) => (
              <li key={l.id}>
                {l.quantity} × {l.item_name} at {ghs(l.unit_price)} = {ghs(l.line_total)}
              </li>
            ))}
          </Box>
        </ResultCard>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          {done.receipt_number && canDownloadReceipt && (
            <ReceiptDownload
              number={done.receipt_number}
              variant="primary"
              label="Download receipt (PDF)"
            />
          )}
          <LinkButton to={`/sales/${done.id}`} variant="secondary">
            View sale details
          </LinkButton>
          <Button icon={ShoppingCart} onClick={reset} sx={{ width: { xs: '100%', sm: 'auto' } }}>
            Sell again
          </Button>
          <LinkButton
            to="/sales"
            icon={ListChecks}
            variant="secondary"
            sx={{ width: { xs: '100%', sm: 'auto' } }}
          >
            Sales list
          </LinkButton>
        </Box>
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1,
        }}
      >
        <PageHeader title="Sell" />
        <LinkButton to="/sales" icon={ListChecks} variant="secondary">
          Sales list
        </LinkButton>
      </Box>
      <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
        Selling at{' '}
        <Box component="strong" sx={{ color: 'text.primary' }}>
          {where.name}
        </Box>
        {me.permissions.includes('working_branch.select') && (
          <Button variant="secondary" sx={{ ml: 1 }} onClick={() => setChangingBranch(true)}>
            Change branch
          </Button>
        )}
      </Box>
      <Box
        component="ol"
        sx={{ m: 0, display: 'flex', listStyle: 'none', flexWrap: 'wrap', gap: 1, p: 0 }}
        aria-label="Steps"
      >
        {steps.map((s, i) => (
          <Box
            component="li"
            key={s}
            sx={{
              borderRadius: '999px',
              border: '1px solid',
              px: 1.5,
              py: 0.5,
              ...(s === step
                ? {
                    borderColor: 'primary.main',
                    bgcolor: 'primary.main',
                    color: 'primary.contrastText',
                  }
                : { borderColor: 'divider', color: 'text.secondary' }),
            }}
          >
            <Typography variant="body2" aria-current={s === step ? 'step' : undefined}>
              Step {i + 1} of 4: {stepTitle[s]}
            </Typography>
          </Box>
        ))}
      </Box>
      <ApiProblem error={sell.error} at={sell.submittedAt} />

      {step === 'items' && (
        <>
          <Card sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <Typography variant="h2">Add items</Typography>
            <ItemPicker
              label="Find an item to sell"
              queryKey={['sell', 'find', where.id]}
              find={findStock}
              added={lines.map((l) => l.item_id)}
              onAdd={(c) => void add(c)}
            />
            {addError && <ApiProblem error={addError.error} at={addError.at} />}
          </Card>
          <Card sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <Typography variant="h2">Sale list</Typography>
            {problem?.list && (
              <Typography
                variant="body1"
                component="p"
                role="alert"
                sx={{ m: 0, color: 'error.main' }}
              >
                {problem.list}
              </Typography>
            )}
            {lines.length === 0 && (
              <Typography variant="body2" component="p" sx={{ m: 0, color: 'text.secondary' }}>
                No items yet.
              </Typography>
            )}
            <Box
              component="ul"
              sx={{
                m: 0,
                display: 'flex',
                listStyle: 'none',
                flexDirection: 'column',
                gap: 1.5,
                p: 0,
              }}
            >
              {lines.map((l) => (
                <Box
                  component="li"
                  key={l.item_id}
                  sx={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 1,
                    borderRadius: 1,
                    border: '1px solid',
                    borderColor: 'divider',
                    p: 1.5,
                  }}
                >
                  <Typography
                    variant="subtitle1"
                    component="p"
                    sx={{ m: 0, overflowWrap: 'anywhere' }}
                  >
                    {l.name}{' '}
                    <Typography variant="caption" component="span" sx={{ color: 'text.secondary' }}>
                      {l.sku}
                    </Typography>
                  </Typography>
                  <Typography variant="body2" component="p" sx={{ m: 0, color: 'text.secondary' }}>
                    {l.available !== undefined && `${l.available} available · `}
                    {l.max ? `List price ${ghs(l.max)} each` : 'No price yet'}
                  </Typography>
                  {l.needsMinimum && (
                    <Typography
                      variant="subtitle1"
                      component="p"
                      role="alert"
                      sx={{ m: 0, color: 'error.main' }}
                    >
                      This item has no minimum price yet, so the sale will be refused. Ask someone
                      who manages prices to set it.
                    </Typography>
                  )}
                  <TextField
                    label={`Quantity: ${l.name}`}
                    inputMode="numeric"
                    autoComplete="off"
                    value={l.quantity}
                    onChange={(e) =>
                      setLines((ls) =>
                        ls.map((x) =>
                          x.item_id === l.item_id ? { ...x, quantity: e.target.value } : x,
                        ),
                      )
                    }
                    error={lineError(l)}
                  />
                  {l.max !== null && (
                    <TextField
                      label={`Price each (GHS): ${l.name}`}
                      hint="Starts at the list price. A lower price must stay inside the allowed range."
                      inputMode="decimal"
                      autoComplete="off"
                      value={l.price}
                      onChange={(e) =>
                        setLines((ls) =>
                          ls.map((x) =>
                            x.item_id === l.item_id ? { ...x, price: e.target.value } : x,
                          ),
                        )
                      }
                      error={priceProblem(l) ?? priceError(l)}
                    />
                  )}
                  <Button
                    variant="secondary"
                    icon={Trash2}
                    aria-label={`Remove ${l.name}`}
                    sx={{ alignSelf: 'flex-start' }}
                    onClick={() => {
                      setLines((ls) => ls.filter((x) => x.item_id !== l.item_id));
                      setProblem(
                        (p) =>
                          p && {
                            ...p,
                            list: undefined,
                            quantities: { ...p.quantities, [l.item_id]: undefined },
                          },
                      );
                    }}
                  >
                    Remove
                  </Button>
                </Box>
              ))}
            </Box>
            {unpricedNote}
          </Card>
          <StickyActions
            summary={
              <Typography variant="body1" component="p" sx={{ m: 0, flex: '1 1 100%' }}>
                Running total: <strong>{ghs(fromCents(total))}</strong>
              </Typography>
            }
          >
            <Button
              icon={ArrowRight}
              sx={{ width: { xs: '100%', sm: 'auto' }, alignSelf: { sm: 'flex-start' } }}
              onClick={() => {
                const quantities = quantityProblems();
                const list =
                  lines.length === 0
                    ? 'Add at least one item.'
                    : lines.some((l) => priceProblem(l))
                      ? 'Fix the prices marked below.'
                      : undefined;
                setProblem({ quantities, list });
                if (!list && Object.values(quantities).every((q) => !q)) {
                  sell.reset();
                  setStep('customer');
                }
              }}
            >
              Next: customer
            </Button>
          </StickyActions>
        </>
      )}

      {step === 'customer' && (
        <Card sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Typography variant="h2">Customer</Typography>
          <Typography variant="body2" component="p" sx={{ m: 0, color: 'text.secondary' }}>
            Type the phone number first. It identifies the customer: a number already on record
            reuses that customer, a new number creates one. You see only customers who have bought
            at this branch, unless your role sees all.
          </Typography>
          <TextField
            label="Customer phone"
            type="tel"
            inputMode="tel"
            autoComplete="off"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              setFound(undefined);
            }}
            error={problem?.phone ?? server?.fieldError('customer.phone')}
          />
          <Button
            variant="secondary"
            icon={Search}
            disabled={looking}
            onClick={() => void lookup()}
            sx={{ alignSelf: 'flex-start' }}
          >
            {looking ? 'Looking…' : 'Find customer'}
          </Button>
          {lookupError && <ApiProblem error={lookupError.error} at={lookupError.at} />}
          {found && (
            <Typography variant="body1" component="p" role="status" sx={{ m: 0 }}>
              Existing customer {found.reference}: {found.name}.{' '}
              {nameLocked ? 'The name on record is used.' : 'You can correct the name below.'}
            </Typography>
          )}
          {found === null && (
            <Typography variant="body1" component="p" role="status" sx={{ m: 0 }}>
              No customer with this number yet. A new customer is created with the sale.
            </Typography>
          )}
          <TextField
            label="Customer name"
            autoComplete="off"
            value={name}
            readOnly={nameLocked}
            onChange={(e) => setName(e.target.value)}
            error={problem?.name ?? server?.fieldError('customer.name')}
          />
          <Typography variant="body2" component="p" sx={{ m: 0 }}>
            <strong>Customer consent.</strong> {CONSENT_TEXT}
          </Typography>
          <TextField
            label="Customer email (optional)"
            type="email"
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={problem?.email ?? server?.fieldError('customer.email')}
          />
          <StickyActions>
            <Button variant="secondary" icon={ArrowLeft} onClick={() => setStep('items')}>
              Back
            </Button>
            <Button
              icon={ArrowRight}
              onClick={() => {
                const next = {
                  quantities: {},
                  phone: phonePattern.test(phone.trim())
                    ? undefined
                    : 'Enter a phone number such as 024 123 4567.',
                  name: name.trim() ? undefined : 'Enter the customer name.',
                  email:
                    email.trim() === '' || /^\S+@\S+\.\S+$/.test(email.trim())
                      ? undefined
                      : 'Enter a valid email address, or leave it empty.',
                };
                if (next.phone || next.name || next.email) setProblem(next);
                else {
                  setProblem(null);
                  setStep('pay');
                }
              }}
            >
              Next: payment
            </Button>
          </StickyActions>
        </Card>
      )}

      {step === 'pay' && (
        <Card sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Typography variant="h2">Payment</Typography>
          <SelectField
            label="Payment method"
            value={payment}
            onChange={(e) => setPayment(e.target.value)}
            error={problem?.payment ?? server?.fieldError('payment_method')}
          >
            <option value="">Choose one</option>
            {paymentCodes.map((c) => (
              <option key={c} value={c}>
                {paymentLabel(c)}
              </option>
            ))}
          </SelectField>
          <StickyActions>
            <Button variant="secondary" icon={ArrowLeft} onClick={() => setStep('customer')}>
              Back
            </Button>
            <Button
              icon={ArrowRight}
              onClick={() => {
                if (!payment) setProblem({ quantities: {}, payment: 'Choose a payment method.' });
                else {
                  setProblem(null);
                  setStep('review');
                }
              }}
            >
              Next: confirm
            </Button>
          </StickyActions>
        </Card>
      )}

      {step === 'review' && (
        <Card sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <Typography variant="h2">Confirm sale</Typography>
          <Box
            component="ul"
            sx={{
              m: 0,
              display: 'flex',
              listStyle: 'none',
              flexDirection: 'column',
              gap: 0.5,
              p: 0,
            }}
          >
            {lines.map((l) => (
              <li key={l.item_id}>
                {Number(l.quantity)} × {l.name} ({l.sku})
                {l.max !== null && amountPattern.test(l.price.trim())
                  ? ` at ${ghs(twoDecimals(l.price))} each`
                  : ''}
              </li>
            ))}
          </Box>
          <Box component="p" sx={{ m: 0 }}>
            Customer: <strong>{name.trim()}</strong> ({phone.trim()}
            {email.trim() ? `, ${email.trim()}` : ''})
          </Box>
          <Box component="p" sx={{ m: 0 }}>
            Payment: <strong>{paymentLabel(payment)}</strong>
          </Box>
          <Typography variant="body1" component="p" sx={{ m: 0 }}>
            Total: <strong>{ghs(fromCents(total))}</strong>
          </Typography>
          {unpricedNote}
          <Typography variant="body2" component="p" sx={{ m: 0, color: 'text.secondary' }}>
            The server checks every price against the allowed range before it records the sale.
          </Typography>
          <ConfirmPanel
            danger={false}
            title="Record this sale? The stock is taken off straight away."
            confirmLabel="Confirm sale"
            pending={sell.isPending}
            onConfirm={() => {
              if (!flight.start()) return;
              setSent(lines.map((l) => l.item_id));
              sell.mutate(body(), { onSettled: flight.end });
            }}
            onCancel={() => setStep('pay')}
          />
        </Card>
      )}
    </Box>
  );
}
