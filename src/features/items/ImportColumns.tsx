import { useState } from 'react';
import Box from '@mui/material/Box';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'components/icons';
import { Button, Card, SelectField } from '../../components/ui';
import { listAttributes, listCategories } from '../categories/categoryApi';

const fixed = [
  ['opening_quantity', 'required: the quantity to add to stock'],
  ['unit_cost', 'required: the cost of one unit (it feeds the average cost)'],
  ['sku', 'an existing SKU is reused as it is; leave empty for a new item'],
  ['category', 'needed for a new item: the category name, the item is created as Draft'],
  ['min_price, max_price', 'new items only: the price range, the maximum is the list price'],
  ['reorder_level', 'optional'],
  ['bin_label', 'optional, warehouse only'],
] as const;

/**
 * What the file may contain, generic for any category: the fixed columns, then one column per attribute of the
 * chosen category (read from the API, never listed here). `name` and `brand` are built-in attributes of every category, so they come with the attribute columns and are needed for a new item. There is no condition or selling price column.
 */
export function ImportColumns() {
  const [category, setCategory] = useState('');
  const categories = useQuery({ queryKey: ['categories'], queryFn: listCategories });
  const attributes = useQuery({
    enabled: category !== '',
    queryKey: ['categories', Number(category), 'attributes'],
    queryFn: () => listAttributes(Number(category)),
  });
  const list = categories.data ?? [];
  const chosen = list.find((c) => String(c.id) === category);
  const attrs = (attributes.data ?? []).filter((a) => a.is_active);
  const header = [
    'sku',
    'category',
    ...attrs.map((a) => a.internal_key),
    'opening_quantity',
    'unit_cost',
  ];
  const download = () => {
    const url = URL.createObjectURL(
      new Blob([`${header.join(',')}\n${chosen ? `,${chosen.name}` : ''}\n`], { type: 'text/csv' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = `import-${chosen?.name.toLowerCase().replace(/\W+/g, '-') ?? 'items'}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <Card sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Box component="h2" sx={{ typography: 'h3', m: 0 }}>
        Columns for your file
      </Box>
      <Box component="ul" aria-label="Columns" sx={{ m: 0, pl: 2.5 }}>
        {fixed.map(([name, note]) => (
          <li key={name}>
            <code>{name}</code>: {note}
          </li>
        ))}
      </Box>
      <Box sx={{ maxWidth: 360 }}>
        <SelectField
          label="Show the attribute columns of"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">Choose a category</option>
          {list.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
      </Box>
      {category !== '' && attributes.isPending && <Box role="status">Loading the columns…</Box>}
      {category !== '' && attributes.isError && (
        <Box role="alert">The columns of this category could not be loaded.</Box>
      )}
      {category !== '' && attributes.data && (
        <>
          {attrs.length === 0 ? (
            <Box component="p" sx={{ m: 0 }}>
              {chosen?.name} has no attributes, so it needs no extra columns.
            </Box>
          ) : (
            <Box
              component="ul"
              aria-label={`Attribute columns of ${chosen?.name}`}
              sx={{ m: 0, pl: 2.5 }}
            >
              {attrs.map((a) => (
                <li key={a.id}>
                  <code>{a.internal_key}</code>: {a.name}
                  {a.required ? ' (needed to activate)' : ''}
                  {a.options.length ? `, one of: ${a.options.join(', ')}` : ''}
                </li>
              ))}
            </Box>
          )}
          <Box>
            <Button variant="secondary" icon={Download} onClick={download}>
              Download CSV header for {chosen?.name}
            </Button>
          </Box>
        </>
      )}
    </Card>
  );
}
