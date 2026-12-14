import { getSupabaseAdmin } from '../supabase-admin.ts';
import { SHARED_DEVICE_COOKIE_NAME } from './api-context.ts';
import { AUTH_COOKIE_NAME, decodeAuthToken } from './auth.ts';
import type { DeviceRecord, FeedItemRecord, WorkspaceRecord } from './constants.ts';
import { decodeSessionToken, SESSION_COOKIE_NAME } from './session.ts';
import type { WorkspaceDeviceSummary } from './useWorkspaceSync.ts';
import { getWorkspaceState } from './workspace-store.ts';

export interface InitialWorkspacePayload {
  workspace: WorkspaceRecord;
  devices: WorkspaceDeviceSummary[];
  items: FeedItemRecord[];
  usedBytes: number;
  userEmail: string | null;
  deviceId: string;
  isSharedDevice?: boolean;
}

export type WorkspaceSnapshotResult =
  | { status: 'ready'; payload: InitialWorkspacePayload; clientInstanceId?: string | null }
  | { status: 'unauthenticated' }
  | { status: 'needs_attach' }
  | { status: 'disconnected' };

export interface CookieReader {
  get(name: string): { value: string } | undefined;
}

/**
 * Strip wrapped-key ciphertext and KDF metadata before sending workspace records to the client.
 */
export function sanitizeWorkspace(workspace: WorkspaceRecord): WorkspaceRecord {
  const {
    wrapped_wmk,
    wmk_salt: _salt,
    wmk_iv: _iv,
    wmk_kdf_iterations: _iter,
    wmk_wrap_kind,
    wmk_fingerprint: _fp,
    ...rest
  } = workspace;
  return {
    ...rest,
    hasWrappedKey: Boolean(wrapped_wmk),
    wmkWrapKind: wmk_wrap_kind ?? null,
  };
}

/**
 * Strip internal `client_instance_id` values before serializing devices to the client.
 */
export function sanitizeDevices(devices: readonly DeviceRecord[]): WorkspaceDeviceSummary[] {
  return devices.map(({ id, workspace_id, label, color_slot, created_at, last_seen_at }) => ({
    id,
    workspace_id,
    label,
    color_slot: color_slot ?? null,
    created_at,
    last_seen_at,
  }));
}

/**
 * Resolve the current session's sanitized workspace snapshot from auth and workspace cookies.
 */
export async function loadSessionWorkspaceSnapshot(
  cookieReader: CookieReader,
  scheduleCleanup?: (fn: () => Promise<void>) => void
): Promise<WorkspaceSnapshotResult> {
  const auth = decodeAuthToken(cookieReader.get(AUTH_COOKIE_NAME)?.value);
  const session = decodeSessionToken(cookieReader.get(SESSION_COOKIE_NAME)?.value);

  if (session) {
    const state = await getWorkspaceState(session.workspaceId, session.deviceId, scheduleCleanup);
    if (state && (!auth || !state.workspace.user_id || state.workspace.user_id === auth.userId)) {
      let userEmail = auth?.email ?? null;
      if (!userEmail && state.workspace.user_id) {
        const supabase = getSupabaseAdmin();
        if (supabase) {
          try {
            const { data } = await supabase.auth.admin.getUserById(state.workspace.user_id);
            userEmail = data.user?.email ?? null;
          } catch {
            userEmail = null;
          }
        }
      }
      const isSharedDevice = cookieReader.get(SHARED_DEVICE_COOKIE_NAME)?.value === '1';
      const activeDevice = state.devices.find((d) => d.id === session.deviceId);
      return {
        status: 'ready',
        clientInstanceId: activeDevice?.client_instance_id ?? null,
        payload: {
          workspace: sanitizeWorkspace(state.workspace),
          devices: sanitizeDevices(state.devices),
          items: state.items,
          usedBytes: state.usedBytes,
          userEmail,
          deviceId: session.deviceId,
          isSharedDevice,
        },
      };
    }
    if (!state || !auth) {
      return { status: 'disconnected' };
    }
  }

  if (!auth) {
    return { status: 'unauthenticated' };
  }

  return { status: 'needs_attach' };
}
