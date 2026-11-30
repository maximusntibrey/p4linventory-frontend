import { api } from '../../api';
import type { components } from '../../api';

type S = components['schemas'];
export type Category = S['Category'];
export type Attribute = S['Attribute'];
export type AttributeDataType = S['AttributeDataType'];

/** Contract 0.9.0 patterns, checked inline so the user sees the rule before the server does. */
export const categoryKeyPattern = /^[a-z][a-z0-9-]{0,49}$/;
export const attributeKeyPattern = /^[a-z][a-z0-9_]{0,49}$/;

export const categoriesKey = ['categories'] as const;
export const attributesKey = (categoryId: number) =>
  ['categories', categoryId, 'attributes'] as const;

export const dataTypes: { value: AttributeDataType; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Whole number' },
  { value: 'decimal', label: 'Decimal number' },
  { value: 'boolean', label: 'Yes or no' },
  { value: 'select', label: 'Choose one' },
  { value: 'multiselect', label: 'Choose several' },
];
export const dataTypeLabel = (t: AttributeDataType) =>
  dataTypes.find((d) => d.value === t)?.label ?? t;
export const hasOptions = (t: AttributeDataType) => t === 'select' || t === 'multiselect';

export const listCategories = () => api('get', '/api/v1/categories/');
export const readCategory = (id: number) =>
  api('get', '/api/v1/categories/{id}/', { path: { id } });
export const createCategory = (body: S['CategoryWrite'], idempotencyKey: string) =>
  api('post', '/api/v1/categories/', { body, idempotencyKey });
export const updateCategory = (id: number, body: S['CategoryWrite'], idempotencyKey: string) =>
  api('patch', '/api/v1/categories/{id}/', { path: { id }, body, idempotencyKey });
export const reorderCategories = (ids: number[], idempotencyKey: string) =>
  api('post', '/api/v1/categories/reorder/', { body: { ids }, idempotencyKey });

export const listAttributes = (id: number) =>
  api('get', '/api/v1/categories/{id}/attributes/', { path: { id } });
export const createAttribute = (id: number, body: S['AttributeWrite'], idempotencyKey: string) =>
  api('post', '/api/v1/categories/{id}/attributes/', { path: { id }, body, idempotencyKey });
export const updateAttribute = (
  id: number,
  attributeId: number,
  body: S['AttributeWrite'],
  idempotencyKey: string,
) =>
  api('patch', '/api/v1/categories/{id}/attributes/{attribute_id}/', {
    path: { id, attribute_id: attributeId },
    body,
    idempotencyKey,
  });
export const reorderAttributes = (id: number, ids: number[], idempotencyKey: string) =>
  api('post', '/api/v1/categories/{id}/attributes/reorder/', {
    path: { id },
    body: { ids },
    idempotencyKey,
  });

/** Active attributes in display order: what an item of the category can carry. */
export const activeAttributes = (c: Category | undefined): Attribute[] =>
  (c?.attributes ?? [])
    .filter((a) => a.is_active)
    .sort((a, b) => a.display_order - b.display_order);

/** A stored attribute value as words for a table cell or summary. */
export const attributeText = (v: unknown): string =>
  v === undefined || v === null || v === ''
    ? '—'
    : typeof v === 'boolean'
      ? v
        ? 'Yes'
        : 'No'
      : Array.isArray(v)
        ? v.join(', ')
        : String(v);

/** The full id list with `id` moved one place, or undefined at the edge. Both reorder endpoints need every id. */
export const movedIds = (ids: number[], id: number, delta: -1 | 1): number[] | undefined => {
  const from = ids.indexOf(id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= ids.length) return undefined;
  const next = [...ids];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
};
