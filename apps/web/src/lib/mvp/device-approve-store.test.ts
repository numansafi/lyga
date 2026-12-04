import assert from 'node:assert/strict';
import test, { after, before, describe, it } from 'node:test';
import {
  approveDeviceRequest,
  claimDeviceApproval,
  createDeviceApproval,
  listPendingApprovalsForWorkspace,
} from './device-approve-store.ts';

test('device-approve-store creates, scopes, approves, and claims once', async () => {
  const t0 = 1_700_000_000_000;
  const entry = await createDeviceApproval(
    {
      workspaceId: 'ws_1',
      requesterDeviceId: 'dev_new',
      requesterLabel: 'Safari on Mac',
      publicKeyB64: 'pub_abc',
      verificationCode: '4821',
    },
    t0
  );

  // Scoped to workspace
  assert.equal((await listPendingApprovalsForWorkspace('ws_other', t0 + 1000)).length, 0);
  assert.equal((await listPendingApprovalsForWorkspace('ws_1', t0 + 1000)).length, 1);

  // Wrong device or wrong workspace cannot claim
  assert.equal(await claimDeviceApproval('ws_1', entry.id, 'dev_wrong', t0 + 1000), null);
  assert.equal(await claimDeviceApproval('ws_other', entry.id, 'dev_new', t0 + 1000), null);

  // Pending claim does not delete entry
  const pending = await claimDeviceApproval('ws_1', entry.id, 'dev_new', t0 + 1000);
  assert.equal(pending?.status, 'pending');

  // Wrong workspace or self-approval cannot approve
  assert.equal(await approveDeviceRequest('ws_other', entry.id, 'dev_approver', 'cipher', t0 + 2000), false);
  assert.equal(await approveDeviceRequest('ws_1', entry.id, 'dev_new', 'cipher', t0 + 2000), false);
  assert.equal(await approveDeviceRequest('ws_1', entry.id, 'dev_approver', 'cipher', t0 + 2000), true);
  // Cannot re-approve once approved
  assert.equal(await approveDeviceRequest('ws_1', entry.id, 'dev_approver', 'cipher2', t0 + 2100), false);

  // No longer listed as pending once approved
  assert.equal((await listPendingApprovalsForWorkspace('ws_1', t0 + 2000)).length, 0);

  // Single-use claim
  const approved = await claimDeviceApproval('ws_1', entry.id, 'dev_new', t0 + 3000);
  assert.equal(approved?.status, 'approved');
  assert.equal(approved?.encryptedPayload, 'cipher');
  assert.equal(await claimDeviceApproval('ws_1', entry.id, 'dev_new', t0 + 4000), null);
});

test('device-approve-store expires requests after TTL', async () => {
  const t0 = 1_700_000_000_000;
  const entry = await createDeviceApproval(
    {
      workspaceId: 'ws_ttl',
      requesterDeviceId: 'dev_new',
      requesterLabel: 'Firefox',
      publicKeyB64: 'pub_xyz',
      verificationCode: '1234',
    },
    t0
  );

  assert.equal((await listPendingApprovalsForWorkspace('ws_ttl', entry.expiresAt + 1)).length, 0);
  assert.equal(await approveDeviceRequest('ws_ttl', entry.id, 'dev_approver', 'cipher', entry.expiresAt + 1), false);
  assert.equal(await claimDeviceApproval('ws_ttl', entry.id, 'dev_new', entry.expiresAt + 1), null);
});

describe('device-approve-store Supabase mode', () => {
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const prevFetch = globalThis.fetch;

  type Handler = (req: { method: string; url: URL; body: string }) => Response;
  let activeHandler: Handler = () => new Response(JSON.stringify([]), { status: 200 });

  function jsonRes(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }

  before(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://mock.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test-key';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = typeof init?.body === 'string' ? init.body : '';
      return activeHandler({ method, url, body });
    }) as typeof fetch;
  });

  after(() => {
    globalThis.fetch = prevFetch;
    if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
  });

  it('creates, lists, approves, and claims requests via Supabase PostgREST', async () => {
    interface Row {
      id: string;
      workspace_id: string;
      requester_device_id: string;
      requester_label: string;
      public_key_b64: string;
      verification_code: string;
      status: 'pending' | 'approved';
      encrypted_payload?: string | null;
      expires_at: string;
    }
    const rows = new Map<string, Row>();
    const t0 = 1_700_000_000_000;

    activeHandler = ({ method, url, body }) => {
      if (method === 'DELETE' && url.searchParams.has('expires_at') && !url.searchParams.has('id')) {
        return jsonRes([]);
      }
      if (method === 'POST') {
        const parsed = JSON.parse(body) as Row;
        rows.set(parsed.id, { ...parsed, encrypted_payload: null });
        return jsonRes([parsed], 201);
      }
      if (method === 'GET') {
        const idFilter = url.searchParams.get('id')?.replace(/^eq\./, '');
        const wsFilter = url.searchParams.get('workspace_id')?.replace(/^eq\./, '');
        const statusFilter = url.searchParams.get('status')?.replace(/^eq\./, '');
        const reqDevFilter = url.searchParams.get('requester_device_id')?.replace(/^eq\./, '');
        const matched = Array.from(rows.values()).filter(
          (r) =>
            (!idFilter || r.id === idFilter) &&
            (!wsFilter || r.workspace_id === wsFilter) &&
            (!statusFilter || r.status === statusFilter) &&
            (!reqDevFilter || r.requester_device_id === reqDevFilter)
        );
        return jsonRes(matched);
      }
      if (method === 'PATCH') {
        const idFilter = url.searchParams.get('id')?.replace(/^eq\./, '');
        const wsFilter = url.searchParams.get('workspace_id')?.replace(/^eq\./, '');
        const statusFilter = url.searchParams.get('status')?.replace(/^eq\./, '');
        const neqReq = url.searchParams.get('requester_device_id')?.replace(/^neq\./, '');
        const row = idFilter ? rows.get(idFilter) : undefined;
        if (
          !row ||
          row.workspace_id !== wsFilter ||
          row.status !== statusFilter ||
          (neqReq && row.requester_device_id === neqReq)
        ) {
          return jsonRes([]);
        }
        const patch = JSON.parse(body) as Partial<Row>;
        Object.assign(row, patch);
        return jsonRes([{ id: row.id }]);
      }
      if (method === 'DELETE') {
        const idFilter = url.searchParams.get('id')?.replace(/^eq\./, '') ?? '';
        const wsFilter = url.searchParams.get('workspace_id')?.replace(/^eq\./, '');
        const reqDevFilter = url.searchParams.get('requester_device_id')?.replace(/^eq\./, '');
        const statusFilter = url.searchParams.get('status')?.replace(/^eq\./, '');
        const row = rows.get(idFilter);
        if (
          !row ||
          row.workspace_id !== wsFilter ||
          row.requester_device_id !== reqDevFilter ||
          row.status !== statusFilter
        ) {
          return jsonRes([]);
        }
        rows.delete(idFilter);
        return jsonRes([row]);
      }
      return jsonRes([]);
    };

    const created = await createDeviceApproval(
      {
        workspaceId: 'ws_supa',
        requesterDeviceId: 'dev_req',
        requesterLabel: 'Chrome on Windows',
        publicKeyB64: 'pk_b64',
        verificationCode: '9182',
      },
      t0
    );

    const listed = await listPendingApprovalsForWorkspace('ws_supa', t0 + 100);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].id, created.id);
    assert.equal(listed[0].status, 'pending');

    // Claim while still pending returns mapped pending entry
    const pendingClaim = await claimDeviceApproval('ws_supa', created.id, 'dev_req', t0 + 200);
    assert.equal(pendingClaim?.status, 'pending');
    assert.equal(pendingClaim?.encryptedPayload, undefined);

    // Self-approval returns false, valid approval returns true
    assert.equal(
      await approveDeviceRequest('ws_supa', created.id, 'dev_req', 'enc-payload', t0 + 300),
      false
    );
    assert.equal(
      await approveDeviceRequest('ws_supa', created.id, 'dev_other', 'enc-payload', t0 + 300),
      true
    );

    // Claim approved returns mapped approved entry once, then null
    const approvedClaim = await claimDeviceApproval('ws_supa', created.id, 'dev_req', t0 + 400);
    assert.equal(approvedClaim?.status, 'approved');
    assert.equal(approvedClaim?.encryptedPayload, 'enc-payload');
    assert.equal(await claimDeviceApproval('ws_supa', created.id, 'dev_req', t0 + 500), null);
  });

  it('propagates Supabase errors across create, list, approve, and claim', async () => {
    const t0 = 1_700_000_000_000;
    activeHandler = () => jsonRes({ message: 'db down' }, 500);

    await assert.rejects(
      () =>
        createDeviceApproval(
          {
            workspaceId: 'ws_err',
            requesterDeviceId: 'dev_req',
            requesterLabel: '',
            publicKeyB64: 'pk',
            verificationCode: '0000',
          },
          t0
        ),
      /Failed to create device approval/
    );
    await assert.rejects(
      () => listPendingApprovalsForWorkspace('ws_err', t0),
      /Failed to list device approvals/
    );
    await assert.rejects(
      () => approveDeviceRequest('ws_err', 'app_1', 'dev_other', 'cipher', t0),
      /Failed to approve device request/
    );
    await assert.rejects(
      () => claimDeviceApproval('ws_err', 'app_1', 'dev_req', t0),
      /Failed to claim approved device request/
    );

    // Claim delete succeeds with 0 rows, fallback pending select fails
    activeHandler = ({ method }) => {
      if (method === 'DELETE') return jsonRes([]);
      return jsonRes({ message: 'select failed' }, 500);
    };
    await assert.rejects(
      () => claimDeviceApproval('ws_err', 'app_1', 'dev_req', t0),
      /Failed to inspect pending device approval/
    );
  });
});
