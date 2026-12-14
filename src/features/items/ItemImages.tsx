import { useId, useState } from 'react';
import Box from '@mui/material/Box';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ImageUp } from 'components/icons';
import { api } from '../../api';
import type { components } from '../../api';
import { newIdempotencyKey } from '../../api/client';
import { ApiProblem } from '../../components/ApiProblem';
import { QueryGate } from '../../components/QueryGate';
import { Button, StatusBadge } from '../../components/ui';

type Image = components['schemas']['ItemImage'];
const types = ['image/jpeg', 'image/png', 'image/webp'];
const maxBytes = 5 * 1024 * 1024;
const maxPictures = 8;

/**
 * The gallery of an item (B15.9): the first visible picture is the cover. Managers add (up to 8), reorder and hide
 * or show; everyone else sees the visible ones. The server decides what is refused (for example hiding the last
 * visible picture of an Active item).
 */
export function ItemImages({ itemId, canManage }: { itemId: number; canManage: boolean }) {
  const qc = useQueryClient();
  const inputId = useId();
  const key = ['items', itemId, 'images'];
  const [file, setFile] = useState<File>();
  const [fileProblem, setFileProblem] = useState<string>();
  const [round, setRound] = useState(0);
  const list = useQuery({
    queryKey: key,
    queryFn: () => api('get', '/api/v1/items/{id}/images/', { path: { id: itemId } }),
  });
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: key });
    await qc.invalidateQueries({ queryKey: ['items'] });
  };
  const add = useMutation({
    mutationFn: (f: File) => {
      const body = new FormData();
      body.append('image', f);
      return api('post', '/api/v1/items/{id}/images/', {
        path: { id: itemId },
        body,
        idempotencyKey: newIdempotencyKey(),
      });
    },
    onSuccess: async () => {
      setFile(undefined);
      setRound((n) => n + 1);
      await refresh();
    },
  });
  const order = useMutation({
    mutationFn: (ids: number[]) =>
      api('put', '/api/v1/items/{id}/images/order/', {
        path: { id: itemId },
        body: { ids },
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: refresh,
  });
  const hide = useMutation({
    mutationFn: (v: { id: number; hidden: boolean }) =>
      api('patch', '/api/v1/items/{id}/images/{image_id}/', {
        path: { id: itemId, image_id: v.id },
        body: { is_hidden: v.hidden },
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: refresh,
  });
  const busy = add.isPending || order.isPending || hide.isPending;
  const choose = (f: File | undefined) => {
    add.reset();
    setFile(undefined);
    setFileProblem(undefined);
    if (!f) return;
    if (!types.includes(f.type))
      setFileProblem('This file type is not allowed. Use a JPEG, PNG or WebP picture.');
    else if (f.size > maxBytes) setFileProblem('This picture is over 5 MB.');
    else setFile(f);
  };
  return (
    <QueryGate query={list} inline>
      {(rows: Image[]) => {
        const move = (i: number, by: number) => {
          const ids = rows.map((r) => r.id);
          [ids[i], ids[i + by]] = [ids[i + by], ids[i]];
          order.mutate(ids);
        };
        return (
          <Box sx={{ display: 'grid', gap: 1.5 }}>
            {rows.length === 0 ? (
              <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
                No pictures in the gallery yet.
              </Box>
            ) : (
              <Box
                component="ol"
                aria-label="Pictures"
                sx={{
                  m: 0,
                  p: 0,
                  listStyle: 'none',
                  display: 'grid',
                  gap: 1.5,
                  gridTemplateColumns: {
                    xs: '1fr',
                    sm: 'repeat(2, minmax(0, 1fr))',
                    md: 'repeat(3, minmax(0, 1fr))',
                  },
                }}
              >
                {rows.map((r, i) => (
                  <Box
                    component="li"
                    key={r.id}
                    sx={{
                      border: 1,
                      borderColor: 'divider',
                      borderRadius: 1,
                      p: 1,
                      display: 'grid',
                      gap: 1,
                    }}
                  >
                    <Box
                      component="img"
                      src={r.url}
                      alt={`Picture ${i + 1} of ${rows.length}`}
                      sx={{
                        width: '100%',
                        maxHeight: 180,
                        objectFit: 'contain',
                        opacity: r.is_hidden ? 0.5 : 1,
                      }}
                    />
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, alignItems: 'center' }}>
                      {i === 0 && !r.is_hidden && <StatusBadge tone="info">Cover</StatusBadge>}
                      {r.is_hidden && <StatusBadge tone="warning">Hidden</StatusBadge>}
                    </Box>
                    {canManage && (
                      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                        <Button
                          variant="secondary"
                          icon={ArrowUp}
                          disabled={busy || i === 0}
                          aria-label={`Move picture ${i + 1} up`}
                          onClick={() => move(i, -1)}
                        >
                          Up
                        </Button>
                        <Button
                          variant="secondary"
                          icon={ArrowDown}
                          disabled={busy || i === rows.length - 1}
                          aria-label={`Move picture ${i + 1} down`}
                          onClick={() => move(i, 1)}
                        >
                          Down
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={busy}
                          aria-label={`${r.is_hidden ? 'Show' : 'Hide'} picture ${i + 1}`}
                          onClick={() => hide.mutate({ id: r.id, hidden: !r.is_hidden })}
                        >
                          {r.is_hidden ? 'Show' : 'Hide'}
                        </Button>
                      </Box>
                    )}
                  </Box>
                ))}
              </Box>
            )}
            <ApiProblem
              error={order.error ?? hide.error}
              at={order.submittedAt || hide.submittedAt}
            />
            {canManage && (
              <Box sx={{ display: 'grid', gap: 1 }}>
                <Box component="label" htmlFor={inputId} sx={{ typography: 'subtitle1' }}>
                  Add another picture
                </Box>
                <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
                  JPEG, PNG or WebP, up to 5 MB, at most {maxPictures} pictures ({rows.length} now).
                </Box>
                <Box
                  component="input"
                  key={round}
                  id={inputId}
                  type="file"
                  accept={types.join(',')}
                  aria-invalid={fileProblem ? true : undefined}
                  sx={{ minHeight: 44 }}
                  onChange={(e) => choose(e.target.files?.[0])}
                />
                {fileProblem && (
                  <Box role="alert" sx={{ typography: 'subtitle1', color: 'error.main' }}>
                    {fileProblem}
                  </Box>
                )}
                <ApiProblem error={add.error} at={add.submittedAt} />
                <Box>
                  <Button
                    icon={ImageUp}
                    disabled={!file || busy}
                    onClick={() => file && add.mutate(file)}
                  >
                    {add.isPending ? 'Uploading…' : 'Add to the gallery'}
                  </Button>
                </Box>
              </Box>
            )}
          </Box>
        );
      }}
    </QueryGate>
  );
}
