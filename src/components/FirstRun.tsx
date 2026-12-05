import { useQuery } from '@tanstack/react-query';
import { Tag } from 'components/icons';
import { useCurrentMe } from '../auth/guards';
import { categoriesKey, listCategories } from '../features/categories/categoryApi';
import { EmptyState, LinkButton } from './ui';

/**
 * Where the category list stands, for screens that must not fire their own request before they know:
 * `first-run` once it has loaded and is empty, `ready` once it has loaded with categories (or when this
 * user is not allowed the catalogue, or the request failed), `loading` until then. The query runs only for a user whose
 * /me holds `items.view`, so a user without it fires no categories request that could come back 403.
 */
export function useFirstRunState(): 'loading' | 'first-run' | 'ready' {
  const canView = useCurrentMe().permissions.includes('items.view');
  const categories = useQuery({
    enabled: canView,
    queryKey: categoriesKey,
    queryFn: listCategories,
  });
  if (!canView || categories.isError) return 'ready';
  if (!categories.isSuccess) return 'loading';
  return categories.data.length === 0 ? 'first-run' : 'ready';
}

/**
 * True once the category list has loaded and is empty: a system nobody has set up yet. Items cannot
 * exist without a category, so this is the one signal every first-run screen shares.
 */
export function useFirstRun(): boolean {
  return useFirstRunState() === 'first-run';
}

/**
 * The first-run empty state. Whoever may manage items (the `items.manage` permission from /me, never a
 * role name) gets a button to create the first category; everyone else is told to ask an administrator.
 */
export function FirstRun() {
  const canManage = useCurrentMe().permissions.includes('items.manage');
  return canManage ? (
    <EmptyState
      icon={Tag}
      title="Start by creating a category"
      description="Every item belongs to a category, and the category decides which fields its items have. Create the first category, then add its attributes and its items."
      action={
        <LinkButton to="/categories" icon={Tag}>
          Create a category
        </LinkButton>
      }
    />
  ) : (
    <EmptyState
      icon={Tag}
      title="Nothing is set up yet"
      description="No category has been created yet, so there is nothing to show here. Ask an administrator to set up the first category."
    />
  );
}
