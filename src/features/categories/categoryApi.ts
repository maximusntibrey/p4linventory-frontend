import { api } from '../../api';
import type { components } from '../../api';
import type { AttributeDataTypeX, AttributeWriteX, AttributeX } from '../../api/attributeExt';

type S = components['schemas'];
export type Category = S['Category'];
/** The contract's Attribute plus the CR1 fields it does not carry yet (see api/attributeExt.ts). */
export type Attribute = AttributeX;
export type AttributeDataType = AttributeDataTypeX;
export type AttributeWrite = AttributeWriteX;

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
  { value: 'date', label: 'Date' },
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

// The typed client knows the 0.9.0 shapes only: the CR1 fields travel through a cast until the F14.2 sync.
export const listAttributes = (id: number) =>
  api('get', '/api/v1/categories/{id}/attributes/', { path: { id } }) as Promise<Attribute[]>;
export const createAttribute = (id: number, body: AttributeWrite, idempotencyKey: string) =>
  api('post', '/api/v1/categories/{id}/attributes/', {
    path: { id },
    body: body as S['AttributeWrite'],
    idempotencyKey,
  });
export const updateAttribute = (
  id: number,
  attributeId: number,
  body: AttributeWrite,
  idempotencyKey: string,
) =>
  api('patch', '/api/v1/categories/{id}/attributes/{attribute_id}/', {
    path: { id, attribute_id: attributeId },
    body: body as S['AttributeWrite'],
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
  ((c?.attributes ?? []) as Attribute[])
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

/** A real calendar day written yyyy-mm-dd (2026-02-30 is not one). */
export const isIsoDate = (v: string): boolean => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return (
    d.getUTCFullYear() === Number(m[1]) &&
    d.getUTCMonth() === Number(m[2]) - 1 &&
    d.getUTCDate() === Number(m[3])
  );
};

/** The label of an attribute field: its name, with the unit in brackets when it has one. */
export const attributeLabel = (a: Pick<Attribute, 'name' | 'unit'>): string =>
  a.unit ? `${a.name} (${a.unit})` : a.name;
