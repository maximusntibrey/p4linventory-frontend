import { useState } from 'react';
import Box from '@mui/material/Box';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Pencil, Trash2, ArrowUp, ArrowDown } from 'components/icons';
import { api, ApiError } from '../../api';
import { useCurrentMe } from '../../auth/guards';
import { Forbidden } from '../../pages/Forbidden';
import {
  DataTable,
  EmptyState,
  PageHeader,
  LinkButton,
  TextField,
  SelectField,
} from '../../components/ui';
import type { Column } from '../../components/ui';

type S = components['schemas'];
type Category = S['ItemCategory'];

export function CategoryManagerPage() {
  const me = useCurrentMe();
  const canManage = me.permissions.includes('items.manage');
  const queryClient = useQueryClient();

  const categories = useQuery({
    queryKey: ['categories'],
    queryFn: () => api('get', '/api/v1/item-categories/'),
  });

  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState<Category | null>(null);

  const createMutation = useMutation({
    mutationFn: (name: string) =>
      api('post', '/api/v1/item-categories/', { body: { name } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      setNewCategoryName('');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) =>
      api('patch', `/api/v1/item-categories/${id}/`, { body: { name } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      setEditingCategory(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api('delete', `/api/v1/item-categories/${id}/`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      setDeleteConfirm(null);
    },
  });

  const reorderMutation = useMutation({
    mutationFn: (categories: Category[]) =>
      api('patch', '/api/v1/item-categories/reorder/', { body: { categories } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories'] });
    },
  });

  if (categories.error instanceof ApiError && categories.error.kind === 'forbidden') {
    return <Forbidden />;
  }

  const data = categories.data ?? [];
  const isLoading = categories.isLoading;

  const columns: Column<Category>[] = [
    {
      id: 'display_order',
      header: '',
      width: 50,
      cell: (cat) => (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <ArrowUp
            sx={{ cursor: 'grab', color: 'text.secondary' }}
            aria-label="Move up"
            size={16}
          />
          <ArrowDown
            sx={{ cursor: 'grab', color: 'text.secondary' }}
            aria-label="Move down"
            size={16}
          />
        </Box>
      ),
    },
    {
      id: 'name',
      header: 'Category',
      cell: (cat) => (
        <Box component="span" sx={{ display: 'flex', flexDirection: 'column' }}>
          <Box sx={{ fontWeight: 600 }}>{cat.name}</Box>
          <Box component="span" sx={{ fontSize: '0.75rem', color: 'text.secondary' }}>
            Key: {cat.internal_key ?? '—'}
          </Box>
        </Box>
      ),
    },
    {
      id: 'subtypes',
      header: 'Sub-types',
      cell: (cat) =>
        cat.subtypes?.map((s) => s.name).join(', ') ?? '—',
    },
    {
      id: 'is_active',
      header: 'Status',
      width: 120,
      cell: (cat) =>
        cat.is_active ? (
          <Box sx={{ color: 'success.main', fontWeight: 500 }}>Active</Box>
        ) : (
          <Box sx={{ color: 'error.main', fontWeight: 500 }}>Inactive</Box>
        ),
    },
    {
      id: 'actions',
      header: '',
      width: 140,
      cell: (cat) => (
        <Box sx={{ display: 'flex', gap: 1 }}>
          {canManage && (
            <>
              <LinkButton
                size="small"
                onClick={() => setEditingCategory(cat)}
                aria-label={`Edit ${cat.name}`}
              >
                <Pencil sx={{ fontSize: 18 }} />
              </LinkButton>
              <LinkButton
                size="small"
                onClick={() => setDeleteConfirm(cat)}
                aria-label={`Deactivate ${cat.name}`}
              >
                <Trash2 sx={{ fontSize: 18, color: 'error.main' }} />
              </LinkButton>
            </>
          )}
        </Box>
      ),
    },
  ];

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader
        title="Category Manager"
        actions={
          canManage && (
            <LinkButton to="#" icon={Plus} onClick={() => setEditingCategory({} as Category)}>
              Add Category
            </LinkButton>
          )
        }
      />

      {editingCategory && (
        <Box
          sx={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            bgcolor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1300,
          }}
          onClick={() => setEditingCategory(null)}
        >
          <Box
            component="form"
            sx={{
              bgcolor: 'background.paper',
              borderRadius: 2,
              p: 3,
              width: '100%',
              maxWidth: 400,
              boxShadow: 3,
            }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              if (editingCategory.id) {
                updateMutation.mutate({ id: editingCategory.id, name: newCategoryName || editingCategory.name });
              } else {
                createMutation.mutate(newCategoryName);
              }
            }}
          >
            <Box component="h3" sx={{ mb: 2 }}>
              {editingCategory.id ? 'Edit Category' : 'Add Category'}
            </Box>
            <TextField
              label="Category Name"
              value={newCategoryName || editingCategory.name}
              onChange={(e) => setNewCategoryName(e.target.value)}
              autoFocus
              required
              error={createMutation.isError || updateMutation.isError}
              helperText={
                createMutation.isError
                  ? 'Failed to create category'
                  : updateMutation.isError
                    ? 'Failed to update category'
                    : undefined
              }
            />
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 2, mt: 3 }}>
              <LinkButton
                variant="outlined"
                onClick={() => {
                  setEditingCategory(null);
                  setNewCategoryName('');
                }}
              >
                Cancel
              </LinkButton>
              <LinkButton
                type="submit"
                disabled={createMutation.isPending || updateMutation.isPending}
              >
                {editingCategory.id ? 'Save' : 'Create'}
              </LinkButton>
            </Box>
          </Box>
        </Box>
      )}

      {deleteConfirm && (
        <Box
          sx={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            bgcolor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1300,
          }}
          onClick={() => setDeleteConfirm(null)}
        >
          <Box
            sx={{
              bgcolor: 'background.paper',
              borderRadius: 2,
              p: 3,
              width: '100%',
              maxWidth: 400,
              boxShadow: 3,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <Box component="h3" sx={{ mb: 2 }}>
              Deactivate Category
            </Box>
            <Box component="p" sx={{ mb: 3, color: 'text.secondary' }}>
              Are you sure you want to deactivate "{deleteConfirm.name}"? This will prevent it from being chosen for new items.
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 2 }}>
              <LinkButton
                variant="outlined"
                onClick={() => setDeleteConfirm(null)}
              >
                Cancel
              </LinkButton>
              <LinkButton
                color="error"
                onClick={() => deleteMutation.mutate(deleteConfirm.id)}
                disabled={deleteMutation.isPending}
              >
                Deactivate
              </LinkButton>
            </Box>
          </Box>
        </Box>
      )}

      {isLoading ? (
        <EmptyState icon="loading" text="Loading categories…" />
      ) : data.length === 0 ? (
        <EmptyState
          icon={<Tag sx={{ fontSize: 48, color: 'text.disabled' }} />}
          text="No categories yet"
          action={
            canManage && (
              <LinkButton onClick={() => setEditingCategory({} as Category)} icon={Plus}>
                Create First Category
              </LinkButton>
            )
          }
        />
      ) : (
        <DataTable
          rows={data}
          columns={columns}
          rowKey="id"
          sortable
          onRowOrderChange={(newRows) => reorderMutation.mutate(newRows)}
        />
      )}
    </Box>
  );
}