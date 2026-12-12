import { useMemo, useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { RouteBoundary } from './ErrorBoundary';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Typography from '@mui/material/Typography';
import { api, rowsOf } from '../api';
import { newIdempotencyKey } from '../api/client';
import { useCurrentMe } from '../auth/guards';
import { dropBranchScoped, meKey, useLogout } from '../auth/session';
import {
  BranchFilterContext,
  BranchSwitchContext,
  useFilterBranches,
} from '../features/workingBranch/BranchFilter';
import { BranchPicker } from '../features/workingBranch/BranchPicker';
import { roleLabels } from '../features/users/labels';
import DashboardLayout from '../layout/Dashboard';
import { ShellContext } from '../layout/Dashboard/shellContext';
import { buildMenu, setMenu } from '../menu-items';
import { useServicesEnabled } from '../features/services/useServices';

/** The signed-in frame: the Mantis drawer and header built from /me, the branch controls, the profile menu and the routed page. */
export function AppShell() {
  const me = useCurrentMe();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const out = useLogout(() => navigate('/login', { replace: true }));
  const [switching, setSwitching] = useState(false);
  const [filter, setFilter] = useState<number>();
  const [profile, setProfile] = useState(false);
  // The server says who must pick (me.must_pick_branch) and who works across all branches
  // (me.all_branches, Super Admin): an "All branches" view with an optional filter, never PUT working-branch.
  const allBranches = me.all_branches;
  const canSwitch = me.permissions.includes('working_branch.select') && !allBranches;
  const mustPick = me.must_pick_branch;
  const changeFilter = (id?: number) => {
    dropBranchScoped(qc);
    setFilter(id);
  };
  const branchList = useFilterBranches(allBranches && (profile || filter !== undefined));
  // Super Admin: a branch picked in the header is also the branch sales are recorded at; "All branches" only clears the view.
  const [viewError, setViewError] = useState<string>();
  const viewBranch = async (id?: number) => {
    setViewError(undefined);
    try {
      if (id !== undefined) {
        const updated = await api('put', '/api/v1/working-branch/', {
          body: { branch_id: id },
          idempotencyKey: newIdempotencyKey(),
        });
        qc.setQueryData(meKey, updated);
      }
      changeFilter(id);
    } catch (e) {
      // The switch was refused or the network failed: the view stays where it was, and the user is told.
      setViewError(e instanceof Error ? e.message : 'The branch could not be switched.');
    }
  };
  // The Services menu entry exists only while the API says the module is on (the settings answer, SERVICES_ENABLED).
  const servicesOn = useServicesEnabled(me.permissions.includes('services.view'));
  // The drawer, the breadcrumbs and the header search read the shared menu object while they render (children render
  // after this component), so it is published here, once per change of its inputs, not on every render.
  useMemo(() => setMenu(buildMenu(me, { services: servicesOn })), [me, servicesOn]);
  // Super Admin works across all branches: the page filters scope a view, they never change the working branch.
  const viewed = branchList.data ? rowsOf(branchList.data).find((b) => b.id === filter) : undefined;
  const branchName = allBranches
    ? (viewed?.name ?? 'All branches')
    : (me.working_branch?.name ?? 'No branch selected');
  const role = roleLabels[me.active_role];
  const homeId = me.user.permanent_location_id;
  const sameAsWorking = homeId !== null && homeId === me.working_branch?.id;
  const home = useQuery({
    enabled: profile && homeId !== null && !sameAsWorking,
    queryKey: ['branches', 'home', homeId],
    queryFn: () => api('get', '/api/v1/locations/{id}/', { path: { id: homeId as number } }),
  });
  const location =
    homeId === null
      ? 'None'
      : sameAsWorking
        ? me.working_branch?.name
        : (home.data?.name ?? (home.isError ? 'Not available' : 'Loading…'));

  return (
    <BranchFilterContext.Provider value={{ branch: filter, setBranch: changeFilter }}>
      <BranchSwitchContext.Provider value={canSwitch ? () => setSwitching(true) : undefined}>
        <ShellContext.Provider
          value={{
            user: {
              name: me.user.full_name,
              loginId: me.user.login_id,
              role,
              location: location ?? 'None',
            },
            branchName,
            branchView: allBranches
              ? {
                  value: filter,
                  options: branchList.data
                    ? rowsOf(branchList.data).map((b) => ({ id: b.id, name: b.name }))
                    : [],
                  onChange: (id?: number) => void viewBranch(id),
                }
              : undefined,
            onSwitchBranch: canSwitch ? () => setSwitching(true) : undefined,
            onChangePassword: () => navigate('/account/password'),
            onLogout: out.logout,
            loggingOut: out.pending,
            logoutError: out.error ?? undefined,
            onProfileOpenChange: setProfile,
          }}
        >
          <DashboardLayout>
            {viewError && (
              <Typography
                role="alert"
                variant="subtitle1"
                component="p"
                color="error.main"
                sx={{ pb: 1 }}
              >
                {viewError}
              </Typography>
            )}
            {out.error && (
              <Typography
                role="alert"
                variant="subtitle1"
                component="p"
                color="error.main"
                sx={{ pb: 1 }}
              >
                {out.error}
              </Typography>
            )}
            {mustPick || switching ? (
              <BranchPicker
                onCancel={mustPick ? undefined : () => setSwitching(false)}
                onDone={() => setSwitching(false)}
              />
            ) : (
              <RouteBoundary>
                <Outlet />
              </RouteBoundary>
            )}
          </DashboardLayout>
        </ShellContext.Provider>
      </BranchSwitchContext.Provider>
    </BranchFilterContext.Provider>
  );
}
