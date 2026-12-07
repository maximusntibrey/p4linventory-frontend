import Box from '@mui/material/Box';
import type { components } from '../../api';
import { SelectField, TextField } from '../../components/ui';

type Attribute = components['schemas']['Attribute'];

/** Draft values by field: `key` for one value, `key:min` and `key:max` for a range. */
export type AttrDraft = Record<string, string>;

const YES_NO = [
  { value: 'true', label: 'Yes' },
  { value: 'false', label: 'No' },
];

/** The query object the API wants: `attr[key]=value` or `attr[key][min]` and `[max]`. Empty fields are left out. */
export function attrQuery(
  draft: AttrDraft,
): Record<string, string | { min?: string; max?: string }> {
  const out: Record<string, string | { min?: string; max?: string }> = {};
  for (const [field, value] of Object.entries(draft)) {
    if (value.trim() === '') continue;
    const [key, bound] = field.split(':');
    if (bound) {
      const range = (out[key] as { min?: string; max?: string } | undefined) ?? {};
      range[bound as 'min' | 'max'] = value.trim();
      out[key] = range;
    } else out[key] = value.trim();
  }
  return out;
}

const isRange = (a: Attribute) =>
  a.data_type === 'number' || a.data_type === 'decimal' || a.data_type === 'date';

/**
 * One filter per searchable attribute of the chosen category, by its data type: a choice for select, multiselect and
 * yes/no, a minimum and maximum for numbers and dates, a text box for text. Nothing is named here: the attributes
 * come from the category, so another category brings other filters.
 */
export function AttributeFilterFields({
  attributes,
  draft,
  onChange,
}: {
  attributes: Attribute[];
  draft: AttrDraft;
  onChange: (next: AttrDraft) => void;
}) {
  const set = (field: string, v: string) => onChange({ ...draft, [field]: v });
  return (
    <>
      {attributes.map((a) => {
        const label = a.unit ? `${a.name} (${a.unit})` : a.name;
        const options =
          a.data_type === 'boolean'
            ? YES_NO
            : a.data_type === 'select' || a.data_type === 'multiselect'
              ? a.options.map((o) => ({ value: o, label: o }))
              : null;
        if (options)
          return (
            <SelectField
              key={a.internal_key}
              label={label}
              value={draft[a.internal_key] ?? ''}
              onChange={(e) => set(a.internal_key, e.target.value)}
            >
              <option value="">All</option>
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </SelectField>
          );
        if (isRange(a)) {
          const type = a.data_type === 'date' ? 'date' : 'text';
          const mode = a.data_type === 'date' ? undefined : 'decimal';
          return (
            <Box
              component="fieldset"
              key={a.internal_key}
              sx={{ border: 0, m: 0, p: 0, minWidth: 0 }}
            >
              <Box component="legend" sx={{ typography: 'subtitle1', p: 0, mb: 0.5 }}>
                {label}
              </Box>
              <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: '1fr 1fr' }}>
                <TextField
                  label={`${a.name}: from`}
                  type={type}
                  inputMode={mode}
                  value={draft[`${a.internal_key}:min`] ?? ''}
                  onChange={(e) => set(`${a.internal_key}:min`, e.target.value)}
                />
                <TextField
                  label={`${a.name}: to`}
                  type={type}
                  inputMode={mode}
                  value={draft[`${a.internal_key}:max`] ?? ''}
                  onChange={(e) => set(`${a.internal_key}:max`, e.target.value)}
                />
              </Box>
            </Box>
          );
        }
        return (
          <TextField
            key={a.internal_key}
            label={label}
            value={draft[a.internal_key] ?? ''}
            onChange={(e) => set(a.internal_key, e.target.value)}
          />
        );
      })}
    </>
  );
}
