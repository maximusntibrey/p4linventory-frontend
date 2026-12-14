import { useState } from 'react';
import Box from '@mui/material/Box';
import { Link, useParams } from 'react-router-dom';
import { useForm, useWatch } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ListChecks,
  Lock,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Save,
} from 'components/icons';
import { ApiError, newIdempotencyKey } from '../../api';
import { useIdempotencyKey } from '../../api/idempotency';
import { useCurrentMe } from '../../auth/guards';
import { ApiProblem } from '../../components/ApiProblem';
import { ConfirmPanel } from '../../components/ConfirmPanel';
import { describeError } from '../../components/ErrorSummary';
import { SuccessNotice } from '../../components/focus';
import { LiveRegion } from '../../components/LiveRegion';
import { QueryGate } from '../../components/QueryGate';
import {
  Button,
  Card,
  CheckField,
  DataTable,
  EmptyState,
  PageHeader,
  SelectField,
  StatusWord,
  TextField,
} from '../../components/ui';
import type { Column } from '../../components/ui';
import { Forbidden } from '../../pages/Forbidden';
import {
  attributeKeyPattern,
  attributesKey,
  categoriesKey,
  createAttribute,
  dataTypeLabel,
  selectableDataTypes,
  hasOptions,
  listAttributes,
  movedIds,
  readCategory,
  reorderAttributes,
  updateAttribute,
} from './categoryApi';
import type { Attribute, AttributeDataType } from './categoryApi';
import { useMoveFocus } from './useMoveFocus';

type Values = {
  internal_key: string;
  name: string;
  data_type: AttributeDataType;
  /** One option per line. */
  options: string;
  required: boolean;
  unit: string;
  help_text: string;
  is_searchable: boolean;
  show_in_list: boolean;
};

const parseOptions = (text: string) =>
  text
    .split(/\r?\n/)
    .map((o) => o.trim())
    .filter(Boolean);

function AttributeForm({
  categoryId,
  attribute,
  onClose,
}: {
  categoryId: number;
  attribute?: Attribute;
  onClose: (saved: boolean) => void;
}) {
  const qc = useQueryClient();
  const keys = useIdempotencyKey();
  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<Values>({
    defaultValues: {
      internal_key: attribute?.internal_key ?? '',
      name: attribute?.name ?? '',
      data_type: attribute?.data_type ?? 'text',
      options: attribute?.options.join('\n') ?? '',
      required: attribute?.required ?? false,
      unit: attribute?.unit ?? '',
      help_text: attribute?.help_text ?? '',
      is_searchable: attribute?.is_searchable ?? false,
      show_in_list: attribute?.show_in_list ?? false,
    },
  });
  const type = useWatch({ control, name: 'data_type' });
  const save = useMutation({
    mutationFn: (v: Values) => {
      const name = v.name.trim();
      const options = hasOptions(attribute?.data_type ?? v.data_type)
        ? parseOptions(v.options)
        : undefined;
      const key = keys.forAction(JSON.stringify([attribute?.id ?? 'new', v]));
      const fields = {
        required: v.required,
        unit: v.unit.trim(),
        help_text: v.help_text.trim(),
        is_searchable: v.is_searchable,
        show_in_list: v.show_in_list,
      };
      if (attribute?.is_locked) {
        // Built in: only these four may change; name, required and active are fixed.
        const { unit, help_text, is_searchable, show_in_list } = fields;
        return updateAttribute(
          categoryId,
          attribute.id,
          { unit, help_text, is_searchable, show_in_list },
          key,
        );
      }
      return attribute
        ? updateAttribute(categoryId, attribute.id, { name, options, ...fields }, key)
        : createAttribute(
            categoryId,
            {
              internal_key: v.internal_key.trim(),
              name,
              data_type: v.data_type,
              options,
              ...fields,
            },
            key,
          );
    },
    onSuccess: async () => {
      keys.done();
      await qc.invalidateQueries({ queryKey: attributesKey(categoryId) });
      await qc.invalidateQueries({ queryKey: categoriesKey });
      onClose(true);
    },
  });
  const server = save.error instanceof ApiError ? save.error : undefined;
  const showOptions = hasOptions(attribute?.data_type ?? type);
  const locked = attribute?.is_locked === true;
  const lockedWhy = 'Built in, locked';
  return (
    <Card sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box component="h2" sx={{ typography: 'h4' }}>
        {attribute ? `Edit ${attribute.name}` : 'Add an attribute'}
      </Box>
      <ApiProblem error={save.error} at={save.submittedAt} />
      <Box
        component="form"
        noValidate
        sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}
        onSubmit={(e) => void handleSubmit((v) => save.mutate(v))(e)}
      >
        {attribute ? (
          <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
            Internal key: <strong>{attribute.internal_key}</strong> · Data type:{' '}
            <strong>{dataTypeLabel(attribute.data_type)}</strong> (both fixed)
          </Box>
        ) : (
          <>
            <TextField
              label="Internal key"
              hint="Lower-case letters, digits and underscores, starting with a letter, for example size_cm. It cannot be changed later."
              autoComplete="off"
              autoCapitalize="none"
              error={errors.internal_key?.message ?? server?.fieldError('internal_key')}
              {...register('internal_key', {
                required: 'Enter an internal key.',
                validate: (v) =>
                  attributeKeyPattern.test(v.trim()) ||
                  'Use lower-case letters, digits and underscores, starting with a letter (up to 50 characters).',
              })}
            />
            <SelectField
              label="Data type"
              hint="It cannot be changed later."
              error={server?.fieldError('data_type')}
              {...register('data_type')}
            >
              {selectableDataTypes().map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </SelectField>
          </>
        )}
        <TextField
          label="Attribute name"
          hint={locked ? lockedWhy : undefined}
          disabled={locked}
          autoComplete="off"
          error={errors.name?.message ?? server?.fieldError('name')}
          {...register('name', {
            required: 'Enter an attribute name.',
            maxLength: { value: 100, message: 'Use 100 characters or fewer.' },
          })}
        />
        {showOptions && !locked && (
          <TextField
            label="Options"
            hint="One option per line."
            multiline
            autoComplete="off"
            error={errors.options?.message ?? server?.fieldError('options')}
            {...register('options', {
              validate: (v) => {
                const list = parseOptions(v);
                if (list.length === 0) return 'Add at least one option.';
                if (new Set(list).size !== list.length) return 'Each option must be different.';
                if (list.some((o) => o.length > 200)) return 'Use 200 characters or fewer.';
                return true;
              },
            })}
          />
        )}
        <TextField
          label="Unit"
          hint="Optional. Shown next to the field on the item form, for example cm or kg."
          autoComplete="off"
          error={errors.unit?.message ?? server?.fieldError('unit')}
          {...register('unit', {
            maxLength: { value: 20, message: 'Use 20 characters or fewer.' },
          })}
        />
        <TextField
          label="Help text"
          hint="Optional. A short explanation shown under the field on the item form."
          multiline
          autoComplete="off"
          error={errors.help_text?.message ?? server?.fieldError('help_text')}
          {...register('help_text', {
            maxLength: { value: 300, message: 'Use 300 characters or fewer.' },
          })}
        />
        {locked && (
          <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
            {lockedWhy}: the name, key, data type, needed-to-activate and active settings cannot
            change.
          </Box>
        )}
        <CheckField
          label="Needed to activate an item"
          disabled={locked}
          {...register('required')}
        />
        <CheckField label="Searchable" {...register('is_searchable')} />
        <CheckField label="Show in the items list" {...register('show_in_list')} />
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <Button type="submit" icon={Save} disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save attribute'}
          </Button>
          <Button variant="secondary" onClick={() => onClose(false)} disabled={save.isPending}>
            Cancel
          </Button>
        </Box>
      </Box>
    </Card>
  );
}

function Attributes({ categoryId, name }: { categoryId: number; name: string }) {
  const qc = useQueryClient();
  const keys = useIdempotencyKey();
  const [form, setForm] = useState<Attribute | 'new' | null>(null);
  const [confirm, setConfirm] = useState<Attribute | null>(null);
  const [notice, setNotice] = useState<string>();
  const [announce, setAnnounce] = useState<string>();
  const list = useQuery({
    queryKey: attributesKey(categoryId),
    queryFn: () => listAttributes(categoryId),
  });
  const rows = list.data ?? [];
  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: attributesKey(categoryId) }),
      qc.invalidateQueries({ queryKey: categoriesKey }),
    ]);
  };

  const toggle = useMutation({
    mutationFn: ({ attribute, activate }: { attribute: Attribute; activate: boolean }) =>
      updateAttribute(
        categoryId,
        attribute.id,
        { is_active: activate },
        keys.forAction(`${activate}:${attribute.id}`),
      ),
    onSuccess: async (_r, { attribute, activate }) => {
      keys.done();
      setConfirm(null);
      setNotice(`${attribute.name} is now ${activate ? 'active' : 'deactivated'}.`);
      await refresh();
    },
  });
  const move = useMutation({
    mutationFn: ({ ids }: { ids: number[]; message: string }) =>
      reorderAttributes(categoryId, ids, newIdempotencyKey()),
    onSuccess: async (_r, { message }) => {
      await refresh();
      setAnnounce(message);
    },
  });
  const keepFocus = useMoveFocus(move.isPending, move.isError);
  const moveBy = (a: Attribute, delta: -1 | 1) => {
    const ids = movedIds(
      rows.map((r) => r.id),
      a.id,
      delta,
    );
    if (!ids) return;
    keepFocus(a.id, delta < 0 ? 'up' : 'down');
    setNotice(undefined);
    setAnnounce(undefined);
    move.mutate({
      ids,
      message: `${a.name} moved ${delta < 0 ? 'up' : 'down'} to position ${ids.indexOf(a.id) + 1} of ${ids.length}.`,
    });
  };

  if (list.error instanceof ApiError && list.error.kind === 'forbidden') return <Forbidden />;

  const columns: Column<Attribute>[] = [
    {
      id: 'name',
      header: 'Attribute',
      cell: (a) => (
        <Box component="span" sx={{ display: 'flex', flexDirection: 'column' }}>
          <strong>{a.name}</strong>
          <Box component="span" sx={{ typography: 'body1', color: 'text.secondary' }}>
            {a.internal_key}
          </Box>
          {a.is_locked && (
            <Box
              component="span"
              sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, typography: 'body1' }}
            >
              <Lock aria-hidden="true" size={16} />
              Built in, locked
            </Box>
          )}
        </Box>
      ),
    },
    { id: 'type', header: 'Data type', cell: (a) => dataTypeLabel(a.data_type) },
    {
      id: 'options',
      header: 'Options',
      cell: (a) => (hasOptions(a.data_type) ? a.options.join(', ') : '—'),
    },
    { id: 'unit', header: 'Unit', cell: (a) => a.unit || '—' },
    {
      id: 'required',
      header: 'Needed to activate',
      cell: (a) => (a.required ? 'Yes' : 'No'),
    },
    {
      id: 'searchable',
      header: 'Searchable',
      cell: (a) => (a.is_searchable ? 'Searchable' : 'Not searchable'),
    },
    {
      id: 'list',
      header: 'In the items list',
      cell: (a) => (a.show_in_list ? 'In the list' : 'Not in the list'),
    },
    {
      id: 'status',
      header: 'Status',
      cell: (a) => <StatusWord status={a.is_active ? 'active' : 'deactivated'} />,
    },
    {
      id: 'actions',
      header: 'Actions',
      cell: (a) => {
        const i = rows.findIndex((r) => r.id === a.id);
        return (
          <Box component="span" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            <Button
              variant="secondary"
              icon={ArrowUp}
              aria-label={`Move ${a.name} up`}
              data-move={`${a.id}-up`}
              disabled={i === 0 || move.isPending}
              onClick={() => moveBy(a, -1)}
            >
              Up
            </Button>
            <Button
              variant="secondary"
              icon={ArrowDown}
              aria-label={`Move ${a.name} down`}
              data-move={`${a.id}-down`}
              disabled={i === rows.length - 1 || move.isPending}
              onClick={() => moveBy(a, 1)}
            >
              Down
            </Button>
            <Button
              variant="secondary"
              icon={Pencil}
              aria-label={`Edit ${a.name}`}
              onClick={() => {
                setNotice(undefined);
                setForm(a);
              }}
            >
              Edit
            </Button>
            {a.is_locked ? null : a.is_active ? (
              <Button
                variant="danger"
                icon={PowerOff}
                aria-label={`Deactivate ${a.name}`}
                onClick={() => {
                  toggle.reset();
                  setNotice(undefined);
                  setConfirm(a);
                }}
              >
                Deactivate
              </Button>
            ) : (
              <Button
                variant="secondary"
                icon={Power}
                aria-label={`Activate ${a.name}`}
                disabled={toggle.isPending}
                onClick={() => toggle.mutate({ attribute: a, activate: true })}
              >
                Activate
              </Button>
            )}
          </Box>
        );
      },
    },
  ];

  return (
    <>
      <PageHeader
        title={`Attributes of ${name}`}
        subtitle="The fields an item of this category carries, in the order shown on the item screens."
        actions={
          !form && (
            <Button
              icon={Plus}
              onClick={() => {
                setNotice(undefined);
                setForm('new');
              }}
            >
              Add an attribute
            </Button>
          )
        }
      />
      <LiveRegion message={announce} />
      {notice && <SuccessNotice>{notice}</SuccessNotice>}
      {form && (
        <AttributeForm
          key={form === 'new' ? 'new' : form.id}
          categoryId={categoryId}
          attribute={form === 'new' ? undefined : form}
          onClose={(saved) => {
            setForm(null);
            if (saved) setNotice('Attribute saved.');
          }}
        />
      )}
      {!confirm && <ApiProblem error={toggle.error} at={toggle.submittedAt} />}
      <ApiProblem error={move.error} at={move.submittedAt} />
      {confirm && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <ApiProblem error={toggle.error} at={toggle.submittedAt} />
          <ConfirmPanel
            title={`Deactivate ${confirm.name}? It can no longer be set on items. Values already stored are kept.`}
            confirmLabel="Yes, deactivate"
            pending={toggle.isPending}
            onConfirm={() => toggle.mutate({ attribute: confirm, activate: false })}
            onCancel={() => setConfirm(null)}
          />
        </Box>
      )}
      <DataTable
        caption="Attributes"
        columns={columns}
        rows={rows}
        rowKey={(a) => String(a.id)}
        state={list.isPending ? 'loading' : list.isError ? 'error' : 'ready'}
        errorMessage={list.isError ? describeError(list.error).title : undefined}
        onRetry={() => void list.refetch()}
        empty={
          <EmptyState
            icon={ListChecks}
            title="No attributes yet"
            description="Add the first attribute."
          />
        }
      />
    </>
  );
}

/** Attribute management for one category. Needs items.manage; the server decides, a 403 shows the 403 page. */
export function AttributeManagerPage() {
  const id = Number(useParams().id);
  const canManage = useCurrentMe().permissions.includes('items.manage');
  const category = useQuery({
    enabled: canManage,
    queryKey: ['categories', id],
    queryFn: () => readCategory(id),
  });
  if (!canManage) return <Forbidden />;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <QueryGate query={category}>
        {(c) => <Attributes categoryId={c.id} name={c.name} />}
      </QueryGate>
      <Box
        component={Link}
        to="/categories"
        sx={{
          display: 'inline-flex',
          minHeight: 44,
          alignItems: 'center',
          gap: 1,
          typography: 'subtitle1',
          color: 'primary.main',
          textDecoration: 'underline',
        }}
      >
        <ArrowLeft aria-hidden="true" size={20} />
        <span>Back to categories</span>
      </Box>
    </Box>
  );
}
