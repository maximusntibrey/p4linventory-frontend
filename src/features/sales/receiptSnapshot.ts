import type { components } from '../../api';

type Receipt = components['schemas']['Receipt'];

export type ReceiptLine = {
  sku: string;
  item_name: string;
  category: string;
  attributes: string[];
  quantity: number;
  unit_price: string;
  line_total: string;
};

export type ReceiptData = {
  number: string;
  kind: Receipt['kind'];
  issuedAt: string;
  shop: string;
  branch: string;
  saleReference: string;
  soldAt: string;
  staff: string;
  staffName: string | null;
  customer: { name: string; phone: string; email: string | null } | null;
  paymentMethod: string;
  lines: ReceiptLine[];
  total: string;
  originalReceipt: string | null;
};

const str = (v: unknown, fallback = ''): string =>
  typeof v === 'string' ? v : typeof v === 'number' ? String(v) : fallback;
const rec = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** "Name (login id)" when the server sent the name, the login id alone otherwise (the name field is newer than the contract copy). */
export const servedBy = (staff: string, staffName?: string | null): string =>
  !staff
    ? (staffName?.trim() ?? '')
    : staffName && staffName.trim() && staffName.trim() !== staff
      ? `${staffName.trim()} (${staff})`
      : staff;

/** Attribute values as short "Name: value" words; whatever shape the snapshot holds, nothing throws. */
const attributeWords = (attrs: unknown): string[] => {
  if (Array.isArray(attrs))
    return attrs.map((a) => {
      const r = rec(a);
      const name = str(r.name ?? r.label);
      const value = str(r.value);
      return name && value ? `${name}: ${value}` : str(a);
    });
  return Object.entries(rec(attrs)).map(([k, v]) => {
    const text = Array.isArray(v) ? v.map((x) => str(x)).join(', ') : str(v);
    return text ? `${k.replace(/_/g, ' ')}: ${text}` : '';
  });
};

/** Reads the frozen snapshot defensively. The server draws the PDF; this only lays the same facts out on screen. */
export function readReceipt(r: Receipt): ReceiptData {
  const s = rec(r.snapshot);
  const customer = rec(s.customer);
  return {
    number: r.number,
    kind: r.kind,
    issuedAt: r.issued_at,
    shop: str(s.shop, 'Payless4Laptops'),
    branch: str(s.branch),
    saleReference: str(s.sale_reference),
    soldAt: str(s.sold_at, r.issued_at),
    staff: str(s.staff),
    staffName: str(s.staff_name) || null,
    customer: str(customer.name)
      ? {
          name: str(customer.name),
          phone: str(customer.phone),
          email: str(customer.email) || null,
        }
      : null,
    paymentMethod: str(s.payment_method),
    lines: (Array.isArray(s.lines) ? s.lines : []).map((l) => {
      const x = rec(l);
      return {
        sku: str(x.sku),
        item_name: str(x.item_name),
        category: str(x.category),
        attributes: attributeWords(x.attributes).filter(Boolean),
        quantity: Number(x.quantity) || 0,
        unit_price: str(x.unit_price),
        line_total: str(x.line_total),
      };
    }),
    total: str(s.total),
    originalReceipt: str(s.original_receipt) || null,
  };
}
