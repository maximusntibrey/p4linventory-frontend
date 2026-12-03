import type { components } from './schema';

type S = components['schemas'];

/**
 * The CR1 attribute fields (backend step B12.3): unit, help text, searchable, show in list, and the date type.
 * They are NOT in the contract copy (0.9.0), and the frontend must not sync before 0.10.0 (F14.2), so they are
 * declared here, once, on top of the generated types. The wire names follow the B12.3 row of tasks.md and are
 * confirmed (or corrected) at the F14.2 sync, which then deletes this file.
 */
export type AttributeDataTypeX = S['AttributeDataType'] | 'date';
export type AttributeFields = {
  unit?: string | null;
  help_text?: string | null;
  is_searchable?: boolean;
  show_in_list?: boolean;
};
export type AttributeX = Omit<S['Attribute'], 'data_type'> &
  AttributeFields & { data_type: AttributeDataTypeX };
export type AttributeWriteX = Omit<S['AttributeWrite'], 'data_type'> &
  AttributeFields & { data_type?: AttributeDataTypeX };
export type CategoryX = Omit<S['Category'], 'attributes'> & { attributes: AttributeX[] };
