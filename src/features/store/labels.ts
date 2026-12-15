import type { components } from '../../api';
import type { Tone } from '../../components/ui/StatusBadge';

export type CmsBlock = components['schemas']['CmsBlock'];
export type CmsKind = components['schemas']['CmsKind'];
type LiveState = CmsBlock['live_state'];

export const STORE_PATH = '/store';
export const storeBlockPath = (id: number) => `/store/blocks/${id}`;

/** The kinds of store content, in the order the pickers list them. */
export const kindOrder: CmsKind[] = [
  'banner',
  'slide',
  'promo',
  'announcement',
  'collection',
  'page',
];
export const kindWords: Record<CmsKind, string> = {
  banner: 'Banner',
  slide: 'Slider slide',
  promo: 'Promo block',
  announcement: 'Announcement bar',
  collection: 'Collection',
  page: 'Static page',
  category_tile: 'Category tile',
  menu: 'Menu link',
  footer: 'Footer text',
  social: 'Social link',
  trust: 'Trust item',
};

/** Live state in words; status is always text as well as colour. */
export const liveWords: Record<LiveState, string> = {
  draft: 'Draft',
  scheduled: 'Scheduled',
  live: 'Live',
  expired: 'Ended',
};
/** Looks only: the tone of a live state. */
export const liveTone: Record<LiveState, Tone> = {
  draft: 'neutral',
  scheduled: 'info',
  live: 'success',
  expired: 'warning',
};
export const liveOrder: LiveState[] = ['draft', 'scheduled', 'live', 'expired'];

const pad = (n: number) => String(n).padStart(2, '0');
/** An ISO time as the value of a datetime-local input (the browser's own time zone). */
export const toLocalInput = (iso: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** The value of a datetime-local input as an ISO time, or null when empty. */
export const fromLocalInput = (v: string): string | null => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
export const whenWords = (iso: string | null): string =>
  iso
    ? new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
    : 'Not set';
