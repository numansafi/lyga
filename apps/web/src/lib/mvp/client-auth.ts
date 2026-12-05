import { getSupabaseBrowser } from '../supabase-browser.ts';
import { clearSharedDeviceSessionState } from './key-store.ts';
import { clearWorkspacePreviewCache } from './preview-blob-cache.ts';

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
    try {
      if (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_STREAMS' });
      }
    } catch {
      // ignore SW messaging errors
    }
    void Promise.allSettled([
      clearSharedDeviceSessionState(),
      clearWorkspacePreviewCache(),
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
