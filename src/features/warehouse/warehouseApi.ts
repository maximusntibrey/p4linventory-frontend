import { api } from '../../api';
import type { components } from '../../api';

export type WarehouseSummaryRow = components['schemas']['WarehouseSummaryRow'];

export type SummaryFilters = {
  q: string;
  category: string;
  status: '' | 'draft' | 'active';
  flag: '' | 'low' | 'zero';
  /** Searchable attribute filters of the chosen category, by internal key. */
  attr: Record<string, string>;
};

export const noFilters: SummaryFilters = { q: '', category: '', status: '', flag: '', attr: {} };

export const warehouseSummaryKey = (f: SummaryFilters, page: number) =>
  ['warehouse', 'summary', f, page] as const;

export const listWarehouseSummary = (f: SummaryFilters, page: number) => {
  const attr = Object.fromEntries(Object.entries(f.attr).filter(([, v]) => v !== ''));
  return api('get', '/api/v1/warehouse/summary/', {
    query: {
      q: f.q || undefined,
      category_id: f.category ? Number(f.category) : undefined,
      status: f.status || undefined,
      flag: f.flag || undefined,
      attr: Object.keys(attr).length ? attr : undefined,
      page,
    },
  });
};
