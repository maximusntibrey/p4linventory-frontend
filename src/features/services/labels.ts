import type { components } from '../../api';
import type { Tone } from '../../components/ui/StatusBadge';

type Status = components['schemas']['ServiceJobStatus'];

/** Status in words (plan section 4). Status is always text as well as colour. */
export const statusWords: Record<Status, string> = {
  received: 'Received',
  diagnosing: 'Diagnosing',
  quoted: 'Quoted',
  approved: 'Approved',
  in_progress: 'In progress',
  at_vendor: 'At vendor',
  ready: 'Ready for collection',
  collected: 'Collected',
  declined: 'Declined',
  cancelled: 'Cancelled',
  abandoned: 'Abandoned',
  unrepairable: 'Unrepairable',
};

/** Looks only: the tone of a status word. Which moves are allowed is the server's call. */
export const statusTone: Record<Status, Tone> = {
  received: 'neutral',
  diagnosing: 'info',
  quoted: 'info',
  approved: 'info',
  in_progress: 'info',
  at_vendor: 'warning',
  ready: 'success',
  collected: 'success',
  declined: 'danger',
  cancelled: 'danger',
  abandoned: 'danger',
  unrepairable: 'warning',
};

export const statusOrder = Object.keys(statusWords) as Status[];

export const priorityWords = { normal: 'Normal', urgent: 'Urgent' } as const;

/** Where the screens live. */
export const SERVICES_PATH = '/services';
export const SERVICES_CUSTOMERS_PATH = '/services/customers';
export const SERVICES_NEW_JOB_PATH = '/services/jobs/new';

/** The job screen of one job. */
export const jobPath = (id: number | string) => `${SERVICES_PATH}/jobs/${id}`;

type Quote = components['schemas']['ServiceQuote'];
type Line = components['schemas']['ServiceQuoteLine'];
type Payment = components['schemas']['ServicePayment'];

export const quoteStateWords: Record<Quote['state'], string> = {
  draft: 'Draft',
  issued: 'Issued, waiting for the customer',
  approved: 'Approved by the customer',
  declined: 'Declined by the customer',
  superseded: 'Replaced by a newer revision',
};
export const quoteStateTone: Record<Quote['state'], Tone> = {
  draft: 'neutral',
  issued: 'info',
  approved: 'success',
  declined: 'danger',
  superseded: 'neutral',
};
export const lineTypeWords: Record<Line['line_type'], string> = {
  labour: 'Labour',
  part: 'Part',
  vendor_fee_passthrough: 'Vendor fee passed on',
  other: 'Other',
};
export const approvalMethodWords: Record<Exclude<Quote['approval_method'], ''>, string> = {
  in_person: 'In person',
  phone: 'By phone',
  message: 'By message',
  written: 'In writing',
  walk_in_verbal: 'Verbal, at the counter',
};
export const paymentKindWords: Record<Payment['kind'], string> = {
  deposit: 'Deposit',
  part_payment: 'Part payment',
  final_payment: 'Final payment',
  refund: 'Refund',
};
export const entryWords: Record<Payment['entry'], string> = {
  payment: 'Payment',
  refund: 'Refund (money out)',
  reversal: 'Reversal',
};
/** Money arrives as a decimal string; this only adds the currency word. */
export const ghs = (m: string) => `GHS ${m}`;
export const when = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
    : 'None yet';
export const dayOnly = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { dateStyle: 'medium' }) : 'None';
