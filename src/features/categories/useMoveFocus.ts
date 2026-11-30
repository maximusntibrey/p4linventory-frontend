import { useEffect, useRef } from 'react';

/**
 * Up/Down buttons are disabled while a move is saved and the row is re-ordered afterwards; both drop
 * keyboard focus. Call `remember(id, 'up' | 'down')` when a move starts: once the move has settled, focus
 * goes back to the same button (or to its twin when the row reached the edge and that button is disabled).
 * Buttons carry `data-move="<id>-<up|down>"`.
 */
export function useMoveFocus(pending: boolean, failed: boolean) {
  const wanted = useRef<{ id: number; dir: 'up' | 'down' }>(undefined);
  useEffect(() => {
    const w = wanted.current;
    // After a failure the error summary takes focus instead.
    if (pending || failed || !w) return;
    wanted.current = undefined;
    const find = (dir: string) =>
      document.querySelector<HTMLButtonElement>(`[data-move="${w.id}-${dir}"]:not(:disabled)`);
    (find(w.dir) ?? find(w.dir === 'up' ? 'down' : 'up'))?.focus();
  }, [pending, failed]);
  return (id: number, dir: 'up' | 'down') => {
    wanted.current = { id, dir };
  };
}
