import { createContext, useContext } from 'react';

/** What the Mantis header needs from our app: the signed-in user, the working branch and the account actions. */
export type ShellState = {
  user: { name: string; loginId: string; role: string; location: string };
  branchName: string;
  /** Present only when the server lets this user switch the working branch. */
  onSwitchBranch?: () => void;
  /** Present only for a user who works across all branches (Super Admin): a global view switch, never PUT working-branch. */
  branchView?: {
    value?: number;
    options: { id: number; name: string }[];
    onChange: (id?: number) => void;
  };
  onChangePassword: () => void;
  onLogout: () => void;
  loggingOut: boolean;
  logoutError?: string;
  /** Lets the shell load the home location only while the profile menu is open. */
  onProfileOpenChange: (open: boolean) => void;
};

export const ShellContext = createContext<ShellState | null>(null);

export function useShell(): ShellState {
  const v = useContext(ShellContext);
  if (!v) throw new Error('useShell must be used inside the app shell');
  return v;
}
