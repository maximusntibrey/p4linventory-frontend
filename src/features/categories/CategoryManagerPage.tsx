import { useState } from 'react';
import Box from '@mui/material/Box';
import { useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  ListChecks,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Save,
  Tag,
} from 'components/icons';
import { ApiError, newIdempotencyKey } from '../../api';
import { useIdempotencyKey } from '../../api/idempotency';
import { useCurrentMe } from '../../auth/guards';
import { ApiProblem } from '../../components/ApiProblem';
import { ConfirmPanel } from '../../components/ConfirmPanel';
import { describeError } from '../../components/ErrorSummary';
import { SuccessNotice } from '../../components/focus';
import { LiveRegion } from '../../components/LiveRegion';
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  LinkButton,
  PageHeader,
  StatusWord,
  TextField,
} from '../../components/ui';
import type { Column } from '../../components/ui';
import { Forbidden } from '../../pages/Forbidden';
import {
  categoriesKey,
  categoryKeyPattern,
  createCategory,
  listCategories,
  movedIds,
  reorderCategories,
  updateCategory,
} from './categoryApi';
import type { Category } from './categoryApi';
import { useMoveFocus } from './useMoveFocus';

type Values = { internal_key: string; name: string };

/** Up to three attribute names, then "and N more". */
const attributeSummary = (c: Category) => {
  const names = c.attributes.map((a) => a.name);
  if (names.length === 0) return 'No attributes';
  const shown = names.slice(0, 3).join(', ');
  const more = names.length > 3 ? ` and ${names.length - 3} more` : '';
  return `${names.length} attribute${names.length === 1 ? '' : 's'}: ${shown}${more}`;
};

function CategoryForm({
  category,
  onClose,
}: {
  category?: Category;
  onClose: (saved: boolean) => void;
}) {
  const qc = useQueryClient();
  const keys = useIdempotencyKey();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<Values>({
    defaultValues: { internal_key: category?.internal_key ?? '', name: category?.name ?? '' },
  });
  const save = useMutation({
    mutationFn: (v: Values) => {
      const name = v.name.trim();
      const key = keys.forAction(`${category?.id ?? 'new'}:${v.internal_key}:${name}`);
      return category
        ? updateCategory(category.id, { name }, key)
        : createCategory({ internal_key: v.internal_key.trim(), name }, key);
    },
    onSuccess: async () => {
      keys.done();
      await qc.invalidateQueries({ queryKey: categoriesKey });
      onClose(true);
    },
  });
  const server = save.error instanceof ApiError ? save.error : undefined;
  // A clash with no field named by the server can only be the name when editing (the key is fixed).
  const nameClash =
    server?.fieldError('name') ??
    (category && server?.kind === 'conflict' && server.errors.length === 0
      ? server.message
      : undefined);
  return (
    <Card sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box component="h2" sx={{ typography: 'h4' }}>
        {category ? `Edit ${category.name}` : 'Add a category'}
      </Box>
      <ApiProblem error={save.error} at={save.submittedAt} />
      <Box
        component="form"
        noValidate
        sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}
        onSubmit={(e) => void handleSubmit((v) => save.mutate(v))(e)}
      >
        {category ? (
          <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
            Internal key: <strong>{category.internal_key}</strong> (fixed)
          </Box>
        ) : (
          <TextField
            label="Internal key"
            hint="Lower-case letters, digits and hyphens, starting with a letter, for example category-two. It cannot be changed later."
            autoComplete="off"
            autoCapitalize="none"
            error={errors.internal_key?.message ?? server?.fieldError('internal_key')}
            {...register('internal_key', {
              required: 'Enter an internal key.',
              validate: (v) =>
                categoryKeyPattern.test(v.trim()) ||
                'Use lower-case letters, digits and hyphens, starting with a letter (up to 50 characters).',
            })}
          />
        )}
        <TextField
          label="Category name"
          autoComplete="off"
          error={errors.name?.message ?? nameClash}
          {...register('name', {
            required: 'Enter a category name.',
            maxLength: { value: 50, message: 'Use 50 characters or fewer.' },
          })}
        />
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <Button type="submit" icon={Save} disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save category'}
          </Button>
          <Button variant="secondary" onClick={() => onClose(false)} disabled={save.isPending}>
            Cancel
          </Button>
        </Box>
      </Box>
    </Card>
  );
}

/**
 * Category Manager. What the user may do comes from /me (items.manage); the server still decides and a
 * 403 is shown as such. Deactivating is a PATCH, there is no delete.
 */
export function CategoryManagerPage() {
  const canManage = useCurrentMe().permissions.includes('items.manage');
  const qc = useQueryClient();
  const keys = useIdempotencyKey();
  const [form, setForm] = useState<Category | 'new' | null>(null);
  const [confirm, setConfirm] = useState<Category | null>(null);
  const [notice, setNotice] = useState<string>();
  const [announce, setAnnounce] = useState<string>();

  const list = useQuery({ queryKey: categoriesKey, queryFn: listCategories });
  const rows = list.data ?? [];

  const toggle = useMutation({
    mutationFn: ({ category, activate }: { category: Category; activate: boolean }) =>
      updateCategory(
        category.id,
        { is_active: activate },
        keys.forAction(`${activate}:${category.id}`),
      ),
    onSuccess: async (_r, { category, activate }) => {
      keys.done();
      setConfirm(null);
      setNotice(`${category.name} is now ${activate ? 'active' : 'deactivated'}.`);
      await qc.invalidateQueries({ queryKey: categoriesKey });
    },
  });
  const move = useMutation({
    mutationFn: ({ ids }: { ids: number[]; message: string }) =>
      reorderCategories(ids, newIdempotencyKey()),
    onSuccess: async (_r, { message }) => {
      await qc.invalidateQueries({ queryKey: categoriesKey });
      setAnnounce(message);
    },
  });
  const keepFocus = useMoveFocus(move.isPending, move.isError);
  const moveBy = (c: Category, delta: -1 | 1) => {
    const ids = movedIds(
      rows.map((r) => r.id),
      c.id,
      delta,
    );
    if (!ids) return;
    keepFocus(c.id, delta < 0 ? 'up' : 'down');
    setNotice(undefined);
    setAnnounce(undefined);
    move.mutate({
      ids,
      message: `${c.name} moved ${delta < 0 ? 'up' : 'down'} to position ${ids.indexOf(c.id) + 1} of ${ids.length}.`,
    });
  };

  if (list.error instanceof ApiError && list.error.kind === 'forbidden') return <Forbidden />;

  const columns: Column<Category>[] = [
    {
      id: 'name',
      header: 'Category',
      cell: (c) => (
        <Box component="span" sx={{ display: 'flex', flexDirection: 'column' }}>
          <strong>{c.name}</strong>
          <Box component="span" sx={{ typography: 'body1', color: 'text.secondary' }}>
            {c.internal_key}
          </Box>
        </Box>
      ),
    },
    { id: 'attributes', header: 'Attributes', cell: attributeSummary },
    {
      id: 'status',
      header: 'Status',
      cell: (c) => <StatusWord status={c.is_active ? 'active' : 'deactivated'} />,
    },
    ...(canManage
      ? [
          {
            id: 'actions',
            header: 'Actions',
            cell: (c: Category) => {
              const i = rows.findIndex((r) => r.id === c.id);
              return (
                <Box component="span" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                  <Button
                    variant="secondary"
                    icon={ArrowUp}
                    aria-label={`Move ${c.name} up`}
                    data-move={`${c.id}-up`}
                    disabled={i === 0 || move.isPending}
                    onClick={() => moveBy(c, -1)}
                  >
                    Up
                  </Button>
                  <Button
                    variant="secondary"
                    icon={ArrowDown}
                    aria-label={`Move ${c.name} down`}
                    data-move={`${c.id}-down`}
                    disabled={i === rows.length - 1 || move.isPending}
                    onClick={() => moveBy(c, 1)}
                  >
                    Down
                  </Button>
                  <Button
                    variant="secondary"
                    icon={Pencil}
                    aria-label={`Edit ${c.name}`}
                    onClick={() => {
                      setNotice(undefined);
                      setForm(c);
                    }}
                  >
                    Edit
                  </Button>
                  <LinkButton
                    variant="secondary"
                    icon={ListChecks}
                    to={`/categories/${c.id}/attributes`}
                    aria-label={`Attributes of ${c.name}`}
                  >
                    Attributes
                  </LinkButton>
                  {c.is_active ? (
                    <Button
                      variant="danger"
                      icon={PowerOff}
                      aria-label={`Deactivate ${c.name}`}
                      onClick={() => {
                        toggle.reset();
                        setNotice(undefined);
                        setConfirm(c);
                      }}
                    >
                      Deactivate
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      icon={Power}
                      aria-label={`Activate ${c.name}`}
                      disabled={toggle.isPending}
                      onClick={() => toggle.mutate({ category: c, activate: true })}
                    >
                      Activate
                    </Button>
                  )}
                </Box>
              );
            },
          },
        ]
      : []),
  ];

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader
        title="Category Manager"
        subtitle="Categories and their attributes, in the order shown on the item screens."
        actions={
          canManage &&
          !form && (
            <Button
              icon={Plus}
              onClick={() => {
                setNotice(undefined);
                setForm('new');
              }}
            >
              Add a category
            </Button>
          )
        }
      />
      <LiveRegion message={announce} />
      {notice && <SuccessNotice>{notice}</SuccessNotice>}
      {form && (
        <CategoryForm
          key={form === 'new' ? 'new' : form.id}
          category={form === 'new' ? undefined : form}
          onClose={(saved) => {
            setForm(null);
            if (saved) setNotice('Category saved.');
          }}
        />
      )}
      {!confirm && <ApiProblem error={toggle.error} at={toggle.submittedAt} />}
      <ApiProblem error={move.error} at={move.submittedAt} />
      {confirm && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <ApiProblem error={toggle.error} at={toggle.submittedAt} />
          <ConfirmPanel
            title={`Deactivate ${confirm.name}? It can no longer be chosen for new items. Existing items keep it.`}
            confirmLabel="Yes, deactivate"
            pending={toggle.isPending}
            onConfirm={() => toggle.mutate({ category: confirm, activate: false })}
            onCancel={() => setConfirm(null)}
          />
        </Box>
      )}
      <DataTable
        caption="Categories"
        columns={columns}
        rows={rows}
        rowKey={(c) => String(c.id)}
        state={list.isPending ? 'loading' : list.isError ? 'error' : 'ready'}
        errorMessage={list.isError ? describeError(list.error).title : undefined}
        onRetry={() => void list.refetch()}
        empty={
          <EmptyState
            icon={Tag}
            title="No categories yet"
            description={canManage ? 'Add the first category.' : 'Nothing here yet.'}
          />
        }
      />
    </Box>
  );
}
