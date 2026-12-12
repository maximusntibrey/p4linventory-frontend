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
