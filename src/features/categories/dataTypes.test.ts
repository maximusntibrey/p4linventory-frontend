import { describe, expect, it } from 'vitest';
import { selectableDataTypes } from './categoryApi';

describe('selectable attribute data types', () => {
  it('offers every data type in the contract, date included', () => {
    const values = selectableDataTypes().map((d) => d.value);
    expect(values).toEqual(
      expect.arrayContaining([
        'text',
        'number',
        'decimal',
        'boolean',
        'select',
        'multiselect',
        'date',
      ]),
    );
  });
});
