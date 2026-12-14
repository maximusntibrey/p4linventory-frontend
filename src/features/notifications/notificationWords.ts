import type { components } from '../../api';

type N = components['schemas']['Notification'];

/** Words and the screen for each kind the app knows. The kind is open-ended on the server, so an unknown one still reads as its own name. */
export const knownKinds: Record<string, { text: string; to?: string }> = {
  assignment_created: { text: 'Stock was assigned to your branch', to: '/receive' },
  dispatch_incoming: { text: 'A delivery is on its way to your branch', to: '/receive' },
  assignment_approved: { text: 'A branch approved an assignment', to: '/assignments' },
  assignment_rejected: { text: 'A branch rejected an assignment', to: '/assignments' },
  transfer_incoming: { text: 'A transfer is on its way to your location', to: '/receive' },
};

const humanise = (t: string) => {
  const s = t.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const text = (v: unknown) => (typeof v === 'string' ? v : undefined);

/** The kind in words, for a list of kinds. */
export const kindLabel = (type: string) => knownKinds[type]?.text ?? humanise(type);

/** One notification in words. Only the reference and a short message or reason of the payload are shown, never the raw payload. */
export function describeNotification(n: N): { title: string; detail?: string; to?: string } {
  const known = knownKinds[n.type];
  const ref = text(n.payload.reference) ?? text(n.payload.dispatch_reference);
  return {
    title: kindLabel(n.type),
    detail: [ref, text(n.payload.message) ?? text(n.payload.note) ?? text(n.payload.reason)]
      .filter(Boolean)
      .join(': '),
    to: known?.to,
  };
}

/** The badge text: the exact count up to 99, then "99+" (assistive technology still gets the exact count). */
export const badgeCount = (n: number) => (n > 99 ? '99+' : String(n));
