import { mapStoreError, privateJson, withWorkspaceSession } from '@/lib/mvp/api-context';
import {
  approveQrLoginChallenge,
  isQrLoginChallengePending,
} from '@/lib/mvp/qr-login-store';
import { getWorkspaceState, removeWorkspaceDevice } from '@/lib/mvp/workspace-store';

export async function POST(req: Request) {
  return withWorkspaceSession(
    'mvp qr-login approve POST',
    'Could not approve QR sign-in.',
    async ({ session, auth }) => {
      const body = (await req.json().catch(() => null)) as {
        id?: unknown;
        encryptedWmk?: unknown;
        replaceDeviceId?: unknown;
      } | null;

      const id = typeof body?.id === 'string' ? body.id.trim() : '';
      const encryptedWmk =
        typeof body?.encryptedWmk === 'string' ? body.encryptedWmk.trim() : '';
      const replaceDeviceId =
        typeof body?.replaceDeviceId === 'string' ? body.replaceDeviceId.trim() : '';

      if (!id || !encryptedWmk) {
        return privateJson({ error: 'Missing QR approval fields.' }, 400);
      }

      if (replaceDeviceId && replaceDeviceId === session.deviceId) {
        return privateJson(
          { error: 'Cannot replace the device currently approving.' },
          400
        );
      }

      const ws = await getWorkspaceState(session.workspaceId, session.deviceId);
      if (!ws || (auth && ws.workspace.user_id && ws.workspace.user_id !== auth.userId)) {
        return privateJson(
          { error: 'Device session is no longer active. Sign in again.' },
          401
        );
      }

      let activePairCode = ws.workspace.pair_code;

      if (replaceDeviceId) {
        const pending = await isQrLoginChallengePending(id);
        if (!pending) {
          return privateJson(
            { error: 'QR code expired. Refresh the QR code on your computer and try again.' },
            410
          );
        }
        const removed = await removeWorkspaceDevice(
          session.workspaceId,
          session.deviceId,
          replaceDeviceId
        );
        if (!removed.ok) {
          return mapStoreError(removed.reason, {
            not_found: 'Device to replace was not found.',
          });
        }
        if (removed.pairCode) {
          activePairCode = removed.pairCode;
        }
      }

      const ok = await approveQrLoginChallenge(id, activePairCode, encryptedWmk);
      if (!ok) {
        return privateJson(
          { error: 'QR code expired. Refresh the QR code on your computer and try again.' },
          410
        );
      }

      return privateJson({ ok: true });
    }
  );
}
