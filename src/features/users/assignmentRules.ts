import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import type { components } from '../../api';

type S = components['schemas'];
type Rule = S['RoleAssignmentRule'];

export const assignmentRulesKey = ['users', 'assignment-rules'] as const;

/** What each role may be given (CR14). The server decides; the screens only show what it allows. */
export const useAssignmentRules = () =>
  useQuery({
    queryKey: assignmentRulesKey,
    queryFn: () => api('get', '/api/v1/users/assignment-rules/'),
    staleTime: 5 * 60_000,
  });

/** The rules of the chosen roles. */
export const rulesFor = (rules: Rule[], roles: S['RoleCode'][]) =>
  rules.filter((r) => roles.includes(r.role));

/** Permissions any of the chosen roles offers. */
export const offeredPermissions = (rules: Rule[], roles: S['RoleCode'][]) => {
  const set = new Set(rulesFor(rules, roles).flatMap((r) => r.permissions));
  return set;
};

/** Location kinds the chosen roles take (empty: no permanent location). */
export const locationKinds = (rules: Rule[], roles: S['RoleCode'][]) =>
  new Set(
    rulesFor(rules, roles)
      .map((r) => r.location_kind)
      .filter((k): k is 'branch' | 'warehouse' => k !== 'none'),
  );

export const locationRequired = (rules: Rule[], roles: S['RoleCode'][]) =>
  rulesFor(rules, roles).some((r) => r.location_required);
