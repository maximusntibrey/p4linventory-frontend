import { useState } from 'react';
import type { FormEvent } from 'react';
import Box from '@mui/material/Box';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { ArrowDown, ArrowLeft, ArrowUp, Save } from 'components/icons';
import { api, ApiError } from '../../api';
import type { components } from '../../api';
import { newIdempotencyKey } from '../../api/client';
import { ApiProblem } from '../../components/ApiProblem';
import { QueryGate } from '../../components/QueryGate';
import {
  Button,
  Card,
  CheckField,
  LinkButton,
  PageHeader,
  StatusBadge,
  TextField,
} from '../../components/ui';
import { NotFound } from '../../pages/NotFound';
import { onlineListKey } from './OnlineCataloguePage';
import { ONLINE_PATH, priceWords, shelves } from './labels';
import type { OnlineItem } from './labels';

type Update = components['schemas']['OnlineItemUpdate'];
const itemKey = (id: number) => ['shop', 'online-item', id] as const;
const imagesKey = (id: number) => ['shop', 'online-images', id] as const;
const sectionHeading = { m: 0, typography: 'h4' } as const;
const SEO_TITLE = 70;
const SEO_DESCRIPTION = 160;

export function OnlineItemEditor() {
  const id = Number(useParams().id);
  const valid = Number.isInteger(id) && id > 0;
  const query = useQuery({
    enabled: valid,
    queryKey: itemKey(id),
    queryFn: () => api('get', '/api/v1/online-items/{id}/', { path: { id } }),
    retry: (n, e) => !(e instanceof ApiError && e.status === 404) && n < 2,
  });
  if (!valid || (query.error instanceof ApiError && query.error.status === 404))
    return <NotFound />;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <QueryGate query={query}>{(item) => <Editor key={item.id} item={item} />}</QueryGate>
    </Box>
  );
}

type Draft = {
  published: boolean;
  featured: boolean;
  best_seller: boolean;
  new_arrival: boolean;
  featured_order: string;
  best_seller_order: string;
  new_arrival_order: string;
  slug: string;
  seo_title: string;
  seo_description: string;
};
const draftOf = (i: OnlineItem): Draft => ({
  published: i.published,
  featured: i.featured,
  best_seller: i.best_seller,
  new_arrival: i.new_arrival,
  featured_order: String(i.featured_order),
  best_seller_order: String(i.best_seller_order),
  new_arrival_order: String(i.new_arrival_order),
  slug: i.slug,
  seo_title: i.seo_title,
  seo_description: i.seo_description,
});
const orderKeys = ['featured_order', 'best_seller_order', 'new_arrival_order'] as const;
const flagKeys = ['published', 'featured', 'best_seller', 'new_arrival'] as const;
const textKeys = ['slug', 'seo_title', 'seo_description'] as const;

/** Only what changed is sent, so the server never sees a field the person did not touch. */
const changes = (item: OnlineItem, d: Draft): Update => {
  const out: Update = {};
  for (const k of flagKeys) if (d[k] !== item[k]) out[k] = d[k];
  for (const k of orderKeys) {
    const n = Number(d[k]);
    if (n !== item[k]) out[k] = n;
  }
  for (const k of textKeys) if (d[k] !== item[k]) out[k] = d[k];
  return out;
};

function Editor({ item }: { item: OnlineItem }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Draft>(() => draftOf(item));
  const [saved, setSaved] = useState(false);
  const [tried, setTried] = useState(false);
  const put = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setSaved(false);
    setDraft((d) => ({ ...d, [k]: v }));
  };
  const save = useMutation({
    mutationFn: (body: Update) =>
      api('patch', '/api/v1/online-items/{id}/', {
        path: { id: item.id },
        body,
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: (made) => {
      qc.setQueryData(itemKey(item.id), made);
      void qc.invalidateQueries({ queryKey: onlineListKey });
      setDraft(draftOf(made));
      setSaved(true);
      setTried(false);
    },
  });
  const server = save.error instanceof ApiError ? save.error : undefined;
  const orderProblem = (k: (typeof orderKeys)[number]) =>
    tried && !/^\d{1,6}$/.test(draft[k].trim())
      ? 'Enter a whole number from 0 to 100000.'
      : tried && Number(draft[k]) > 100000
        ? 'Enter a whole number from 0 to 100000.'
        : server?.fieldError(k);
  const slugProblem =
    tried && draft.slug.trim() !== draft.slug
      ? 'Remove spaces around the slug.'
      : server?.fieldError('slug');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (orderKeys.some((k) => !/^\d{1,6}$/.test(draft[k].trim()) || Number(draft[k]) > 100000))
      return;
    if (draft.slug.trim() !== draft.slug) return;
    const body = changes(item, draft);
    if (Object.keys(body).length === 0) {
      setSaved(true);
      return;
    }
    save.mutate(body);
  };
  return (
    <>
      <PageHeader
        title={item.name}
        subtitle={`${item.sku}. Online details.`}
        actions={
          <LinkButton to={ONLINE_PATH} variant="secondary" icon={ArrowLeft}>
            All online items
          </LinkButton>
        }
      />
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
        <StatusBadge
          tone={item.published ? 'success' : 'neutral'}
          variant={item.published ? 'soft' : 'outline'}
        >
          {item.published ? 'Published' : 'Not published'}
        </StatusBadge>
        {!item.publishable && (
          <Box component="span" sx={{ color: 'text.secondary' }}>
            Cannot be published yet: the item must be Active and have a price.
          </Box>
        )}
      </Box>
      <Card>
        <Box
          component="form"
          noValidate
          aria-label="Online details"
          onSubmit={submit}
          sx={{ display: 'grid', gap: 2 }}
        >
          <Box component="h2" sx={sectionHeading}>
            Website
          </Box>
          <CheckField
            label="Published on the website"
            checked={draft.published}
            onChange={(e) => put('published', e.target.checked)}
          />
          <Box component="h2" sx={sectionHeading}>
            Shelves
          </Box>
          <Box sx={{ display: 'grid', gap: 1.5 }}>
            {shelves.map((s) => (
              <Box
                key={s.flag}
                sx={{
                  display: 'grid',
                  gap: 1,
                  gridTemplateColumns: { xs: '1fr', sm: 'minmax(0, 1fr) minmax(0, 1fr)' },
                  alignItems: 'end',
                }}
              >
                <CheckField
                  label={s.label}
                  checked={draft[s.flag]}
                  onChange={(e) => put(s.flag, e.target.checked)}
                />
                <TextField
                  label={`${s.label} position`}
                  hint="Lowest first. Items with the same number are listed by name."
                  inputMode="numeric"
                  value={draft[s.order]}
                  onChange={(e) => put(s.order, e.target.value)}
                  error={orderProblem(s.order)}
                />
              </Box>
            ))}
          </Box>
          <Box component="h2" sx={sectionHeading}>
            Address and search
          </Box>
          <TextField
            label="Slug"
            hint="The address of this item on the website. Lower-case letters, digits and single dashes. Another item may already use it; the server tells you. The old address keeps redirecting."
            value={draft.slug}
            onChange={(e) => put('slug', e.target.value)}
            error={slugProblem}
            autoCapitalize="none"
            spellCheck={false}
          />
          <TextField
            label="Search title"
            hint={`${draft.seo_title.length} of ${SEO_TITLE} characters`}
            maxLength={SEO_TITLE}
            value={draft.seo_title}
            onChange={(e) => put('seo_title', e.target.value)}
            error={server?.fieldError('seo_title')}
          />
          <TextField
            label="Search description"
            hint={`${draft.seo_description.length} of ${SEO_DESCRIPTION} characters`}
            multiline
            maxLength={SEO_DESCRIPTION}
            value={draft.seo_description}
            onChange={(e) => put('seo_description', e.target.value)}
            error={server?.fieldError('seo_description')}
          />
          <Box component="h2" sx={sectionHeading}>
            Price and stock
          </Box>
          <Box component="dl" sx={{ m: 0, display: 'grid', gap: 0.5 }}>
            <Box component="dt" sx={{ typography: 'subtitle1' }}>
              Price shown online (read-only)
            </Box>
            <Box component="dd" sx={{ m: 0 }}>
              {priceWords(item.max_price)}
            </Box>
            <Box component="dt" sx={{ typography: 'subtitle1' }}>
              Stock (read-only)
            </Box>
            <Box component="dd" sx={{ m: 0, color: 'text.secondary' }}>
              Not changed here. The website shows availability from the stock records.
            </Box>
          </Box>
          <ApiProblem error={save.error} at={save.submittedAt} />
          {saved && !save.isError && (
            <Box role="status" sx={{ typography: 'subtitle1', color: 'success.dark' }}>
              Saved.
            </Box>
          )}
          <Box>
            <Button type="submit" icon={Save} loading={save.isPending}>
              Save changes
            </Button>
          </Box>
        </Box>
      </Card>
      <ImagesCard itemId={item.id} />
    </>
  );
}

/** Picture order: the first is the cover. Moves go through the items API, which decides who may reorder. */
function ImagesCard({ itemId }: { itemId: number }) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: imagesKey(itemId),
    queryFn: () => api('get', '/api/v1/items/{id}/images/', { path: { id: itemId } }),
  });
  const move = useMutation({
    mutationFn: (ids: number[]) =>
      api('put', '/api/v1/items/{id}/images/order/', {
        path: { id: itemId },
        body: { ids },
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: (made) => qc.setQueryData(imagesKey(itemId), made),
  });
  const [note, setNote] = useState('');
  return (
    <Card>
      <Box sx={{ display: 'grid', gap: 1.5 }}>
        <Box component="h2" sx={sectionHeading}>
          Picture order
        </Box>
        <QueryGate query={query} inline>
          {(images) => {
            const ids = images.map((i) => i.id);
            const swap = (from: number, to: number) => {
              const next = [...ids];
              [next[from], next[to]] = [next[to], next[from]];
              setNote(`Picture ${from + 1} moved to place ${to + 1}.`);
              move.mutate(next);
            };
            if (images.length === 0)
              return (
                <Box component="p" sx={{ m: 0 }}>
                  This item has no pictures yet.
                </Box>
              );
            return (
              <Box component="ol" sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gap: 1 }}>
                {images.map((img, i) => (
                  <Box
                    component="li"
                    key={img.id}
                    sx={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      gap: 1.5,
                      border: '1px solid',
                      borderColor: 'divider',
                      borderRadius: 1,
                      p: 1,
                    }}
                  >
                    <Box
                      component="img"
                      src={img.url}
                      alt=""
                      width={56}
                      height={56}
                      sx={{ objectFit: 'cover', borderRadius: 1 }}
                    />
                    <Box component="span" sx={{ flex: '1 1 8rem', minWidth: 0 }}>
                      {`Picture ${i + 1}${i === 0 ? ' (cover)' : ''}${img.is_hidden ? ', hidden' : ''}`}
                    </Box>
                    <Button
                      variant="secondary"
                      icon={ArrowUp}
                      disabled={i === 0 || move.isPending}
                      aria-label={`Move picture ${i + 1} up`}
                      onClick={() => swap(i, i - 1)}
                    >
                      Move up
                    </Button>
                    <Button
                      variant="secondary"
                      icon={ArrowDown}
                      disabled={i === images.length - 1 || move.isPending}
                      aria-label={`Move picture ${i + 1} down`}
                      onClick={() => swap(i, i + 1)}
                    >
                      Move down
                    </Button>
                  </Box>
                ))}
              </Box>
            );
          }}
        </QueryGate>
        <ApiProblem error={move.error} at={move.submittedAt} />
        <Box role="status" sx={{ color: 'text.secondary' }}>
          {move.isSuccess ? note : ''}
        </Box>
      </Box>
    </Card>
  );
}
