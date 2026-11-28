import { getSupabaseBrowser } from '../supabase-browser.ts';

let redirectingToLogin = false;

export function resetUnauthorizedRedirectForTest(): void {
  redirectingToLogin = false;
}

/**
 * Redirects to /login?disconnected=1 when an authenticated /api/mvp/* request
 * returns 401 (for example, when this device was disconnected or replaced).
 */
export function handleWorkspaceUnauthorized(status: number): boolean {
  if (status !== 401 || typeof window === 'undefined') return false;
  if (!redirectingToLogin) {
    redirectingToLogin = true;
    void Promise.allSettled([
      getSupabaseBrowser()?.auth.signOut(),
      fetch('/api/auth/session', { method: 'DELETE' }),
    ]).finally(() => {
      window.location.replace('/login?disconnected=1');
    });
  }
  return true;
}

export async function workspaceFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const res = await fetch(input, init);
  handleWorkspaceUnauthorized(res.status);
  return res;
}
