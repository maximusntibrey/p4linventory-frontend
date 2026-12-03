import { Controller, useForm, useWatch } from 'react-hook-form';
import type { Control, UseFormRegister } from 'react-hook-form';
import Box from '@mui/material/Box';
import { useQuery } from '@tanstack/react-query';
import { Save } from 'components/icons';
import { api, ApiError } from '../../api';
import { useCurrentMe } from '../../auth/guards';
import type { components } from '../../api';
import { twoDecimals } from '../../lib/money';
import {
  activeAttributes,
  attributeLabel,
  categoriesKey,
  isIsoDate,
  listCategories,
} from '../categories/categoryApi';
import type { Attribute } from '../categories/categoryApi';
import { Button, CheckField, SelectField, TextField } from '../../components/ui';

type S = components['schemas'];
type Raw = string | boolean | string[];
type Values = {
  name: string;
  category: string;
  brand: string;
  price: string;
  description: string;
  /** Attribute values by internal_key, as the form holds them (text for numbers). */
  attr: Record<string, Raw>;
};

type Props = {
  /** Present when editing. */
  item?: S['Item'];
  pending: boolean;
  error: unknown;
  /** A second failed request of the page (activating): its errors on `dynamic_attributes.<key>` show on the fields too. */
  activationError?: unknown;
  onSubmit: (body: S['ItemWrite']) => void;
  submitLabel: string;
};

/** A stored value as the form holds it. */
const toForm = (v: unknown): Raw | undefined =>
  typeof v === 'boolean' || Array.isArray(v)
    ? (v as Raw)
    : v === null || v === undefined
      ? undefined
      : String(v);

/** Format checks only. What is needed to activate is the server's decision. */
const formatRule = (a: Attribute) => ({
  validate: (v: unknown) => {
    if (typeof v !== 'string' || v.trim() === '') return true;
    if (a.data_type === 'number' && !/^-?\d+$/.test(v.trim())) return 'Enter a whole number.';
    if (a.data_type === 'decimal' && !/^-?\d+(\.\d+)?$/.test(v.trim())) {
      return 'Enter a number, for example 15.6.';
    }
    if (a.data_type === 'text' && v.trim().length > 200) return 'Use 200 characters or fewer.';
    if (a.data_type === 'date' && !isIsoDate(v.trim())) {
      return 'Enter a real date, for example 2026-12-01.';
    }
    return true;
  },
});

/** One checkbox per option; the value is the list of ticked options. */
function MultiSelect({
  attribute,
  control,
  hint,
  message,
}: {
  attribute: Attribute;
  control: Control<Values>;
  hint?: string;
  message?: string;
}) {
  return (
    <Controller
      control={control}
      name={`attr.${attribute.internal_key}`}
      render={({ field }) => {
        const ticked = Array.isArray(field.value) ? field.value : [];
        return (
          <Box
            component="fieldset"
            aria-invalid={message ? true : undefined}
            sx={{ m: 0, minWidth: 0, border: 0, p: 0 }}
          >
            <Box component="legend" sx={{ p: 0, typography: 'subtitle1' }}>
              {attributeLabel(attribute)}
            </Box>
            {hint && (
              <Box component="p" sx={{ m: 0, typography: 'body1', color: 'text.secondary' }}>
                {hint}
              </Box>
            )}
            {attribute.options.map((o) => (
              <CheckField
                key={o}
                label={o}
                name={`${field.name}.${o}`}
                checked={ticked.includes(o)}
                onChange={(e) =>
                  field.onChange(
                    (e.target as HTMLInputElement).checked
                      ? [...ticked, o]
                      : ticked.filter((x) => x !== o),
                  )
                }
              />
            ))}
            {message && (
              <Box
                component="p"
                role="alert"
                sx={{ m: 0, typography: 'subtitle1', color: 'error.main' }}
              >
                {message}
              </Box>
            )}
          </Box>
        );
      }}
    />
  );
}

/**
 * Category-driven item form. Choosing a category shows that category's active attributes (CR1), each
 * with the control its data type needs. Saving always makes or keeps a Draft; what an item needs to be
 * active is the server's decision, shown as errors on `dynamic_attributes.<key>`.
 */
export function ItemForm({ item, pending, error, activationError, onSubmit, submitLabel }: Props) {
  // The price field exists only when /me lists prices.manage; without it selling_price is never sent.
  const canPrice = useCurrentMe().permissions.includes('prices.manage');
  const categories = useQuery({ queryKey: categoriesKey, queryFn: listCategories });
  const brands = useQuery({
    queryKey: ['items', 'brands'],
    queryFn: () => api('get', '/api/v1/brands/'),
  });
  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors },
  } = useForm<Values>({
    defaultValues: {
      name: item?.name ?? '',
      category: String(item?.category_id ?? ''),
      brand: String(item?.brand_id ?? ''),
      price: item?.selling_price ?? '',
      description: item?.description ?? '',
      attr: Object.fromEntries(
        Object.entries(item?.dynamic_attributes ?? {}).flatMap(([k, v]) => {
          const raw = toForm(v);
          return raw === undefined ? [] : [[k, raw]];
        }),
      ),
    },
  });
  const categoryId = useWatch({ control, name: 'category' });
  const fieldError = (field: string) =>
    [error, activationError]
      .flatMap((e) => (e instanceof ApiError ? [e.fieldError(field)] : []))
      .find(Boolean);
  const category = categories.data?.find((c) => String(c.id) === categoryId);
  const attributes = activeAttributes(category);
  const ready = categories.isSuccess && brands.isSuccess ? 'ready' : 'loading';

  const submit = handleSubmit((v) => {
    const same = item !== undefined && Number(v.category) === item.category_id;
    const stored = same ? (item.dynamic_attributes ?? {}) : {};
    // The sent object replaces the stored one: values of attributes that are no longer offered stay.
    const dynamic: Record<string, unknown> = Object.fromEntries(
      Object.entries(stored).filter(([k]) => !attributes.some((a) => a.internal_key === k)),
    );
    for (const a of attributes) {
      const raw = v.attr[a.internal_key];
      const key = a.internal_key;
      if (a.data_type === 'boolean') {
        // An unticked box is sent only if the item already had that value.
        if (raw === true || (raw === false && stored[key] !== undefined)) dynamic[key] = raw;
      } else if (Array.isArray(raw)) {
        if (raw.length > 0) dynamic[key] = raw;
      } else if (typeof raw === 'string' && raw.trim() !== '') {
        dynamic[key] = a.data_type === 'number' ? Number(raw) : raw.trim();
      }
    }
    const body: S['ItemWrite'] = {
      name: v.name.trim(),
      category_id: Number(v.category),
      brand_id: Number(v.brand),
      description: v.description.trim(),
      dynamic_attributes: dynamic,
    };
    if (canPrice && v.price.trim() !== '') body.selling_price = twoDecimals(v.price);
    onSubmit(body);
  });

  const dynamicField = (a: Attribute) => {
    const field = `dynamic_attributes.${a.internal_key}`;
    const name = `attr.${a.internal_key}` as `attr.${string}`;
    const message =
      (errors.attr?.[a.internal_key] as { message?: string } | undefined)?.message ??
      fieldError(field);
    // The attribute's own help text first, then the activation rule.
    const hint =
      [a.help_text?.trim(), a.required ? 'Needed to activate this item.' : undefined]
        .filter(Boolean)
        .join(' ') || undefined;
    const label = attributeLabel(a);
    const reg = (register as UseFormRegister<Values>)(name, formatRule(a));
    switch (a.data_type) {
      case 'boolean':
        return (
          <Box key={a.id} sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            <CheckField label={label} {...reg} />
            {hint && (
              <Box component="p" sx={{ m: 0, typography: 'body1', color: 'text.secondary' }}>
                {hint}
              </Box>
            )}
            {message && (
              <Box component="p" sx={{ m: 0, typography: 'subtitle1', color: 'error.main' }}>
                {message}
              </Box>
            )}
          </Box>
        );
      case 'multiselect':
        return (
          <MultiSelect key={a.id} attribute={a} control={control} hint={hint} message={message} />
        );
      case 'select':
        return (
          <SelectField key={a.id} label={label} hint={hint} error={message} {...reg}>
            <option value="">Not set</option>
            {a.options.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </SelectField>
        );
      default:
        return (
          <TextField
            key={a.id}
            label={label}
            hint={hint}
            error={message}
            type={a.data_type === 'date' ? 'date' : undefined}
            autoComplete="off"
            inputMode={
              a.data_type === 'number' ? 'numeric' : a.data_type === 'decimal' ? 'decimal' : 'text'
            }
            {...reg}
          />
        );
    }
  };

  return (
    <Box
      component="form"
      noValidate
      sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}
      onSubmit={(e) => void submit(e)}
    >
      <TextField
        label="Name"
        autoComplete="off"
        error={errors.name?.message ?? fieldError('name')}
        {...register('name', { required: 'Enter the item name.' })}
      />
      <SelectField
        key={`category-${ready}`}
        label="Category"
        error={errors.category?.message ?? fieldError('category_id')}
        {...register('category', {
          required: 'Choose a category.',
          onChange: () => setValue('attr', {}),
        })}
      >
        <option value="">Choose…</option>
        {(categories.data ?? [])
          // Deactivated categories are not offered; an item keeps its own.
          .filter((c) => c.is_active || c.id === item?.category_id)
          .map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
      </SelectField>
      <SelectField
        key={`brand-${ready}`}
        label="Brand"
        error={errors.brand?.message ?? fieldError('brand_id')}
        {...register('brand', { required: 'Choose a brand.' })}
      >
        <option value="">Choose…</option>
        {(brands.data ?? [])
          // Only active brands are offered; an item keeps its own brand even if it was deactivated since.
          .filter((b) => b.is_active || b.id === item?.brand_id)
          .map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
              {b.is_active ? '' : ' (deactivated)'}
            </option>
          ))}
      </SelectField>
      {canPrice && (
        <TextField
          label="Selling price (GHS)"
          hint={
            item?.selling_price
              ? 'A price can be changed but not removed. Leaving this empty keeps the current price.'
              : 'Optional. An item cannot be sold until it has a price.'
          }
          inputMode="decimal"
          autoComplete="off"
          error={errors.price?.message ?? fieldError('selling_price')}
          {...register('price', {
            validate: (v) =>
              v.trim() === '' ||
              /^\d+(\.\d{1,2})?$/.test(v.trim()) ||
              'Enter a price such as 1250.00. It cannot be negative.',
          })}
        />
      )}
      <TextField
        label="Description"
        multiline
        autoComplete="off"
        error={errors.description?.message ?? fieldError('description')}
        {...register('description')}
      />
      {category && attributes.length > 0 && (
        <Box
          component="fieldset"
          sx={{
            m: 0,
            minWidth: 0,
            borderRadius: 1,
            border: '1px solid',
            borderColor: 'divider',
            p: 1.5,
          }}
        >
          <Box component="legend" sx={{ px: 0.5, typography: 'h4' }}>
            {category.name} details
          </Box>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {attributes.map(dynamicField)}
          </Box>
        </Box>
      )}
      {(categories.isError || brands.isError) && (
        <Box component="p" role="alert" sx={{ m: 0, typography: 'subtitle1', color: 'error.main' }}>
          The categories or brands could not be loaded. Reload the page to try again.
        </Box>
      )}
      <Button type="submit" icon={Save} disabled={pending || ready === 'loading'}>
        {pending ? 'Saving…' : submitLabel}
      </Button>
    </Box>
  );
}
