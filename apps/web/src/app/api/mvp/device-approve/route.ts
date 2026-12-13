import { after } from 'next/server';
import { privateJson, withWorkspaceSession } from '@/lib/mvp/api-context';
import {
  approveDeviceRequest,
  claimDeviceApproval,
  createDeviceApproval,
  listPendingApprovalsForWorkspace,
} from '@/lib/mvp/device-approve-store';
import { verifyWorkspaceDevice } from '@/lib/mvp/workspace-store';

export async function GET(req: Request) {
  return withWorkspaceSession(
    'mvp device-approve GET',
    'Unable to load device approval requests.',
    async ({ session }) => {
      const { workspaceId, deviceId } = session;
      const verified = await verifyWorkspaceDevice(workspaceId, deviceId);
      if (!verified) {
        return privateJson(
          { error: 'This device was disconnected.', code: 'DEVICE_DISCONNECTED' },
          401
        );
      }
      const url = new URL(req.url);
      const id = url.searchParams.get('id')?.trim();

      if (id) {
        const entry = await claimDeviceApproval(workspaceId, id, deviceId);
        if (!entry) {
          return privateJson({ status: 'expired' });
        }
        if (entry.status === 'approved' && entry.encryptedPayload) {
          return privateJson({
            status: 'approved',
            encryptedPayload: entry.encryptedPayload,
          });
        }
        return privateJson({ status: 'pending' });
      }

      const pending = (await listPendingApprovalsForWorkspace(workspaceId))
        .filter((r) => r.requesterDeviceId !== deviceId)
        .map((r) => ({
          id: r.id,
          requesterLabel: r.requesterLabel,
          publicKeyB64: r.publicKeyB64,
          verificationCode: r.verificationCode,
          expiresAt: r.expiresAt,
        }));
      return privateJson({ pending });
    }
  );
}

export async function POST(req: Request) {
  return withWorkspaceSession(
    'mvp device-approve POST',
    'Unable to create device approval request.',
    async ({ session }) => {
      const { workspaceId, deviceId } = session;
      const verified = await verifyWorkspaceDevice(workspaceId, deviceId);
      if (!verified) {
        return privateJson(
          { error: 'This device was disconnected.', code: 'DEVICE_DISCONNECTED' },
          401
        );
      }
      const body = (await req.json().catch(() => null)) as {
        publicKeyB64?: unknown;
        verificationCode?: unknown;
        label?: unknown;
      } | null;
      const publicKeyB64 = typeof body?.publicKeyB64 === 'string' ? body.publicKeyB64.trim() : '';
      const verificationCode =
        typeof body?.verificationCode === 'string' ? body.verificationCode.trim() : '';
      const requesterLabel = typeof body?.label === 'string' ? body.label.trim() : 'New Browser';

      if (!publicKeyB64 || publicKeyB64.length > 256 || !/^\d{4}$/.test(verificationCode)) {
        return privateJson({ error: 'Invalid approval request.' }, 400);
      }

      const entry = await createDeviceApproval({
        workspaceId,
        requesterDeviceId: deviceId,
        requesterLabel,
        publicKeyB64,
        verificationCode,
      });

      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (supabaseUrl && serviceRoleKey && process.env.LYGA_LOCAL_MODE !== 'true') {
        after(async () => {
          try {
            await fetch(`${supabaseUrl.replace(/\/$/, '')}/realtime/v1/api/broadcast`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                apikey: serviceRoleKey,
                Authorization: `Bearer ${serviceRoleKey}`,
              },
              body: JSON.stringify({
                messages: [
                  {
                    topic: `ws:${workspaceId}`,
                    event: 'refresh',
                    payload: { ts: Date.now(), op: 'approval' },
                  },
                ],
              }),
              signal: AbortSignal.timeout(4000),
            });
          } catch {
            // Non-fatal: client-side broadcast and visibility refresh remain as fallbacks.
          }
        });
      }

      return privateJson({
        id: entry.id,
        expiresAt: entry.expiresAt,
      });
    }
  );
}

export async function PATCH(req: Request) {
  return withWorkspaceSession(
    'mvp device-approve PATCH',
    'Unable to approve device request.',
    async ({ session }) => {
      const { workspaceId, deviceId } = session;
      const verified = await verifyWorkspaceDevice(workspaceId, deviceId);
      if (!verified) {
        return privateJson(
          { error: 'This device was disconnected.', code: 'DEVICE_DISCONNECTED' },
          401
        );
      }
      const body = (await req.json().catch(() => null)) as {
        id?: unknown;
        encryptedPayload?: unknown;
      } | null;
      const id = typeof body?.id === 'string' ? body.id.trim() : '';
      const encryptedPayload =
        typeof body?.encryptedPayload === 'string' ? body.encryptedPayload.trim() : '';

      if (!id || !encryptedPayload || encryptedPayload.length > 4096) {
        return privateJson({ error: 'Invalid approval payload.' }, 400);
      }

      const ok = await approveDeviceRequest(workspaceId, id, deviceId, encryptedPayload);
      if (!ok) {
        return privateJson({ error: 'Approval request expired or not found.' }, 404);
      }
      return privateJson({ ok: true });
    }
  );
}
