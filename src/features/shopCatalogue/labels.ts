import type { components } from '../../api';

export type OnlineItem = components['schemas']['OnlineItem'];
export type ApiKey = components['schemas']['ApiKey'];

export const ONLINE_PATH = '/online-catalogue';
export const onlineItemPath = (id: number) => `/online-catalogue/${id}`;
export const API_KEYS_PATH = '/api-keys';

export const priceWords = (p: string | null) => (p ? `GHS ${p}` : 'No price yet');

/** The shelves an item can be put on, in the order the screen lists them. */
export const shelves = [
  { flag: 'featured', order: 'featured_order', label: 'Featured' },
  { flag: 'best_seller', order: 'best_seller_order', label: 'Best seller' },
  { flag: 'new_arrival', order: 'new_arrival_order', label: 'New arrival' },
] as const;

export const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
    : 'Never';
