import { useState } from 'react';
import Box from '@mui/material/Box';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, CheckCircle2, Ban } from 'components/icons';
import { api } from '../../api';
import type { components } from '../../api';
import { useIdempotencyKey } from '../../api/idempotency';
import { useCurrentMe } from '../../auth/guards';
import { ApiProblem } from '../../components/ApiProblem';
import { ConfirmPanel } from '../../components/ConfirmPanel';
import { SuccessNotice } from '../../components/focus';
import { QueryGate } from '../../components/QueryGate';
import { ImageUpload } from './ImageUpload';
import { ItemImages } from './ItemImages';
import { HistorySection, PriceSection, StockSection } from './ItemSections';
import { ItemForm } from './ItemForm';
import { attributeText, categoriesKey, listCategories } from '../categories/categoryApi';
import { averageCost, costText, ghs, itemStatusBadge, withoutCost } from './labels';
import { Button, Card, PageHeader, StatusWord } from '../../components/ui';

type S = components['schemas'];
type Warning = S['ItemWithCostAndWarnings']['warnings'][number];
type Shown = S['Item'] | S['ItemWithCost'];

function Warnings({ list }: { list: Warning[] }) {
  if (list.length === 0) return null;
  return (
    <Box
      role="status"
      sx={{
        borderRadius: 1,
        border: '1px solid',
        borderColor: 'warning.main',
        bgcolor: 'warning.lighter',
        p: 1.5,
        color: 'warning.main',
      }}
    >
      <Box
        component="p"
        sx={{ m: 0, display: 'flex', alignItems: 'center', gap: 1, fontWeight: 600 }}
      >
        <AlertTriangle aria-hidden="true" size={20} />
        <span>This item may already exist. It was still saved.</span>
      </Box>
      <Box component="ul" sx={{ m: 0, mt: 0.5, listStyle: 'disc', pl: 5, fontSize: '0.875rem' }}>
        {list.map((w, i) => (
          <li key={i}>
            {w.message}{' '}
            <Box
              component={Link}
              to={`/items/${w.item_id}`}
              sx={{ fontWeight: 600, textDecoration: 'underline' }}
            >
              Open that item
            </Box>
          </li>
        ))}
      </Box>
    </Box>
  );
}

function Detail({
  item,
  withCost,
  canManage,
  canPrice,
}: {
  item: Shown;
  withCost: boolean;
  canManage: boolean;
  canPrice: boolean;
}) {
  const qc = useQueryClient();
  const from = useLocation().state as { notice?: string; warnings?: Warning[] } | null;
  const [notice, setNotice] = useState(from?.notice);
  const [warnings, setWarnings] = useState<Warning[]>(from?.warnings ?? []);
  const [confirm, setConfirm] = useState(false);
  const editKeys = useIdempotencyKey();
  const statusKeys = useIdempotencyKey();
  const remember = (row: S['ItemWithCost']) => {
    qc.setQueryData(['items', 'one', item.id, withCost], withCost ? row : withoutCost(row));
    void qc.invalidateQueries({ queryKey: ['items', 'list'] });
  };
  const edit = useMutation({
    mutationFn: (body: S['ItemWrite']) =>
      api('patch', '/api/v1/items/{id}/', {
        path: { id: item.id },
        body,
        idempotencyKey: editKeys.forAction(JSON.stringify(body)),
      }),
    onSuccess: ({ warnings: w, ...row }) => {
      editKeys.done();
      setNotice('Changes saved.');
      setWarnings(w);
      remember(row);
    },
  });
  const move = useMutation({
    mutationFn: (to: 'active' | 'discontinued') =>
      api('post', '/api/v1/items/{id}/status/', {
        path: { id: item.id },
        body: { status: to },
        idempotencyKey: statusKeys.forAction(to),
      }),
    onSuccess: (row) => {
      statusKeys.done();
      setConfirm(false);
      setWarnings([]);
      setNotice(`${row.display_name} is now ${itemStatusBadge[row.status].label}.`);
      remember(row);
    },
  });
  const badge = itemStatusBadge[item.status];
  const categories = useQuery({ queryKey: categoriesKey, queryFn: listCategories });
  const category = categories.data?.find((c) => c.id === item.category_id);
  const stored = item.dynamic_attributes ?? {};
  // Every attribute of the category that has a value, inactive ones too (stored values are kept).
  const attributes = [...(category?.attributes ?? [])]
    .sort((a, b) => a.display_order - b.display_order)
    .filter((a) => stored[a.internal_key] !== undefined);

  return (
    <>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <PageHeader title={item.display_name} />
        <Box
          component="p"
          sx={{
            m: 0,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 1,
            color: 'text.secondary',
          }}
        >
          <span>{item.sku}</span>
          <StatusWord status={badge.status} label={badge.label} />
        </Box>
      </Box>
      {notice && <SuccessNotice>{notice}</SuccessNotice>}
      <Warnings list={warnings} />
      <Card sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        <Box component="h2" sx={{ typography: 'h4' }}>
          Summary
        </Box>
        {category && (
          <Box component="p" sx={{ m: 0 }}>
            {category.name}
          </Box>
        )}
        {attributes.length > 0 && (
          <Box
            component="dl"
            sx={{
              m: 0,
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 2fr)',
              gap: 0.5,
            }}
          >
            {attributes.map((a) => (
              <Box key={a.id} sx={{ display: 'contents' }}>
                <Box component="dt" sx={{ color: 'text.secondary' }}>
                  {a.name}
                </Box>
                <Box component="dd" sx={{ m: 0 }}>
                  {attributeText(stored[a.internal_key])}
                </Box>
              </Box>
            ))}
          </Box>
        )}
        <Box component="p" sx={{ m: 0, fontWeight: 600 }}>
          {item.max_price ? `List price ${ghs(item.max_price)}` : 'No price yet'}
          {item.min_price ? ` · Minimum ${ghs(item.min_price)}` : ''}
        </Box>
        {canPrice && item.needs_minimum && (
          <Box component="p" role="status" sx={{ m: 0 }}>
            <StatusWord status="low" label="Set minimum" /> This item has a price but no minimum, so
            it cannot be sold. Enter the minimum price in Details below.
          </Box>
        )}
        {withCost && averageCost(item) !== undefined && (
          <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
            Average cost: {costText(averageCost(item) ?? null)}
          </Box>
        )}
      </Card>
      <Card sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box component="h2" sx={{ typography: 'h4' }}>
          Picture
        </Box>
        {item.status === 'draft' && !item.image_url && (
          <Box component="p" role="status" sx={{ m: 0, typography: 'subtitle1' }}>
            Add a picture to activate this item. A Draft without a picture cannot be made Active.
          </Box>
        )}
        <ImageUpload item={item} canManage={canManage} onUploaded={remember} />
      </Card>
      <Card sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box component="h2" sx={{ typography: 'h4' }}>
          Gallery
        </Box>
        <ItemImages itemId={item.id} canManage={canManage} />
      </Card>
      <PriceSection item={item} />
      <StockSection item={item} />
      <HistorySection item={item} />
      {canManage && (
        <>
          <Card sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <Box component="h2" sx={{ typography: 'h4' }}>
              Details
            </Box>
            <ApiProblem error={edit.error} at={edit.submittedAt} />
            <ItemForm
              key={`${item.id}|${item.updated_at}`}
              item={item}
              pending={edit.isPending}
              error={edit.error}
              activationError={move.error}
              submitLabel="Save changes"
              onSubmit={(body) => {
                setNotice(undefined);
                edit.mutate(body);
              }}
            />
          </Card>
          <Card sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <Box component="h2" sx={{ typography: 'h4' }}>
              Status
            </Box>
            <ApiProblem error={move.error} at={move.submittedAt} />
            {confirm ? (
              <ConfirmPanel
                title={`Discontinue ${item.display_name}? A discontinued item cannot be made active again.`}
                confirmLabel="Discontinue item"
                pending={move.isPending}
                onConfirm={() => move.mutate('discontinued')}
                onCancel={() => {
                  setConfirm(false);
                  move.reset();
                }}
              />
            ) : (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                {item.status === 'draft' && (
                  <Button
                    icon={CheckCircle2}
                    disabled={move.isPending}
                    onClick={() => {
                      setNotice(undefined);
                      move.mutate('active');
                    }}
                  >
                    {move.isPending ? 'Working…' : 'Activate item'}
                  </Button>
                )}
                {item.status === 'active' && (
                  <Button
                    variant="danger"
                    icon={Ban}
                    onClick={() => {
                      setNotice(undefined);
                      move.reset();
                      setConfirm(true);
                    }}
                  >
                    Discontinue item
                  </Button>
                )}
              </Box>
            )}
          </Card>
        </>
      )}
    </>
  );
}

export function ItemDetail() {
  const id = Number(useParams().id);
  const me = useCurrentMe();
  const withCost = me.permissions.includes('items.view_cost');
  const detail = useQuery({
    queryKey: ['items', 'one', id, withCost],
    queryFn: () =>
      withCost
        ? api('get', '/api/v1/costed-items/{id}/', { path: { id } })
        : api('get', '/api/v1/items/{id}/', { path: { id } }),
  });
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <QueryGate query={detail}>
        {(item) => (
          <Detail
            item={item}
            withCost={withCost}
            canManage={me.permissions.includes('items.manage')}
            canPrice={me.permissions.includes('prices.manage')}
          />
        )}
      </QueryGate>
      <Box
        component={Link}
        to="/items"
        sx={{
          display: 'inline-flex',
          minHeight: 44,
          alignItems: 'center',
          gap: 1,
          fontWeight: 600,
          color: 'primary.main',
          textDecoration: 'underline',
        }}
      >
        <ArrowLeft aria-hidden="true" size={20} />
        <span>Back to items</span>
      </Box>
    </Box>
  );
}
