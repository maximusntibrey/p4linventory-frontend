import { Controller, useForm, useWatch } from 'react-hook-form';
import type { Control, UseFormRegister } from 'react-hook-form';
import Box from '@mui/material/Box';
import { useQuery } from '@tanstack/react-query';
import { Save } from 'components/icons';
import { ApiError } from '../../api';
import { useCurrentMe } from '../../auth/guards';
import type { components } from '../../api';
import { amountPattern, twoDecimals } from '../../lib/money';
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
  category: string;
  /** Base range, as typed. Both or neither. */
  min: string;
  max: string;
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

/** The base range: money with at most 2 decimals, above 0, both ends together, minimum at most maximum. */
const rangeRule = (
  value: string,
  end: 'min' | 'max',
  get: (name: 'min' | 'max') => string,
): true | string => {
  const v = value.trim();
  const other = get(end === 'min' ? 'max' : 'min').trim();
  if (v === '')
    return other === '' ? true : `Enter the ${end === 'min' ? 'minimum' : 'maximum'} too.`;
  if (!amountPattern.test(v) || Number(v) <= 0) return 'Enter a price above 0 such as 1250.00.';
  if (other !== '' && amountPattern.test(other) && end === 'min' && Number(v) > Number(other))
    return 'The minimum cannot be above the maximum.';
  return true;
};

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
 * Category-driven item form (CR1, owner 2026-12-01): the category, that category's active attributes, and the
 * base price range (minimum and maximum). Nothing else: Name and Brand are the built-in, required attributes of every category (B18.1). Saving always makes
 * or keeps a Draft; what an item needs to be active is the server's decision, shown as errors on
 * `dynamic_attributes.<key>`.
 */
export function ItemForm({ item, pending, error, activationError, onSubmit, submitLabel }: Props) {
  // The range fields exist only when /me lists prices.manage; without it no price is ever sent.
  const canPrice = useCurrentMe().permissions.includes('prices.manage');
  const categories = useQuery({ queryKey: categoriesKey, queryFn: listCategories });
  const {
    register,
    handleSubmit,
    control,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<Values>({
    defaultValues: {
      category: String(item?.category_id ?? ''),
      min: item?.min_price ?? '',
      max: item?.max_price ?? '',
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
  const ready = categories.isSuccess ? 'ready' : 'loading';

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
      category_id: Number(v.category),
      dynamic_attributes: dynamic,
    };
    // Both ends together, and only when one of them changed: an unchanged range is not sent again.
    const min = v.min.trim() === '' ? '' : twoDecimals(v.min);
    const max = v.max.trim() === '' ? '' : twoDecimals(v.max);
    if (
      canPrice &&
      min !== '' &&
      max !== '' &&
      (min !== item?.min_price || max !== item?.max_price)
    ) {
      body.min_price = min;
      body.max_price = max;
    }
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
      [
        a.help_text?.trim(),
        a.is_locked
          ? 'Needed to save this item.'
          : a.required
            ? 'Needed to activate this item.'
            : undefined,
      ]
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
      {canPrice && (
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
            Price range (GHS)
          </Box>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <TextField
              label="Maximum price (GHS)"
              hint={
                item?.max_price
                  ? 'The list price. A range can be changed but not removed: leaving both empty keeps the current range.'
                  : 'The list price. Optional now; an item cannot be sold until it has a range.'
              }
              inputMode="decimal"
              autoComplete="off"
              error={errors.max?.message ?? fieldError('max_price')}
              {...register('max', { validate: (v) => rangeRule(v, 'max', getValues) })}
            />
            <TextField
              label="Minimum price (GHS)"
              hint="The lowest price a sale may use. Above 0 and at most the maximum."
              inputMode="decimal"
              autoComplete="off"
              error={errors.min?.message ?? fieldError('min_price')}
              {...register('min', {
                validate: (v) =>
                  item?.needs_minimum && v.trim() === '' ? true : rangeRule(v, 'min', getValues),
              })}
            />
          </Box>
        </Box>
      )}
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
      {categories.isError && (
        <Box component="p" role="alert" sx={{ m: 0, typography: 'subtitle1', color: 'error.main' }}>
          The categories could not be loaded. Reload the page to try again.
        </Box>
      )}
      <Button type="submit" icon={Save} disabled={pending || ready === 'loading'}>
        {pending ? 'Saving…' : submitLabel}
      </Button>
    </Box>
  );
}
