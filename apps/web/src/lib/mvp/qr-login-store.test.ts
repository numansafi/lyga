import assert from 'node:assert/strict';
import test, { after, before, describe, it } from 'node:test';
import {
  approveQrLoginChallenge,
  createQrLoginChallenge,
  isQrLoginChallengePending,
  pollQrLoginChallenge,
} from './qr-login-store.ts';

test('qr-login-store creates, approves, and claims once', async () => {
  const t0 = 1_700_000_000_000;
  const { id, secret } = await createQrLoginChallenge(t0);

  assert.equal(await isQrLoginChallengePending(id, t0 + 500), true);
  assert.deepEqual(await pollQrLoginChallenge(id, secret, t0 + 1000), { status: 'pending' });
  assert.deepEqual(await pollQrLoginChallenge(id, 'wrong-secret', t0 + 1000), {
    status: 'expired',
  });

  assert.equal(await approveQrLoginChallenge(id, 'ABCD1234', 'enc-wmk-blob', t0 + 2000), true);
  assert.equal(await isQrLoginChallengePending(id, t0 + 2500), false);
  // Cannot re-approve an already-approved challenge
  assert.equal(await approveQrLoginChallenge(id, 'ZZZZ9999', 'other-blob', t0 + 2500), false);

  assert.deepEqual(await pollQrLoginChallenge(id, secret, t0 + 3000), {
    status: 'approved',
    pairCode: 'ABCD1234',
    encryptedWmk: 'enc-wmk-blob',
  });

  // One-time claim: second poll returns expired
  assert.deepEqual(await pollQrLoginChallenge(id, secret, t0 + 4000), { status: 'expired' });
});

test('qr-login-store expires challenges after TTL', async () => {
  const t0 = 1_700_000_000_000;
  const { id, secret, expiresAt } = await createQrLoginChallenge(t0);
  assert.equal(await isQrLoginChallengePending(id, expiresAt + 1), false);
  assert.equal(await approveQrLoginChallenge(id, 'ABCD1234', 'enc', expiresAt + 1), false);
  assert.deepEqual(await pollQrLoginChallenge(id, secret, expiresAt + 1), { status: 'expired' });
});

describe('qr-login-store Supabase mode', () => {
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

  it('creates, checks, approves, and claims challenges via Supabase PostgREST', async () => {
    interface Row {
      id: string;
      secret: string;
      status: string;
      expires_at: string;
      pair_code?: string;
      encrypted_wmk?: string;
    }
    const rows = new Map<string, Row>();
    const t0 = 1_700_000_000_000;

    activeHandler = ({ method, url, body }) => {
      if (method === 'DELETE' && !url.searchParams.has('id')) {
        // Prune expired
        return jsonRes([]);
      }
      if (method === 'POST') {
        const parsed = JSON.parse(body) as Row;
        rows.set(parsed.id, parsed);
        return jsonRes([parsed], 201);
      }
      if (method === 'GET') {
        const idFilter = url.searchParams.get('id')?.replace(/^eq\./, '') ?? '';
        const statusFilter = url.searchParams.get('status')?.replace(/^eq\./, '');
        const row = rows.get(idFilter);
        if (!row || (statusFilter && row.status !== statusFilter)) {
          return jsonRes([]);
        }
        return jsonRes([row]);
      }
      if (method === 'PATCH') {
        const idFilter = url.searchParams.get('id')?.replace(/^eq\./, '') ?? '';
        const statusFilter = url.searchParams.get('status')?.replace(/^eq\./, '');
        const row = rows.get(idFilter);
        if (!row || (statusFilter && row.status !== statusFilter)) {
          return jsonRes([]);
        }
        const patch = JSON.parse(body) as Partial<Row>;
        Object.assign(row, patch);
        return jsonRes([{ id: row.id }]);
      }
      if (method === 'DELETE') {
        const idFilter = url.searchParams.get('id')?.replace(/^eq\./, '') ?? '';
        const row = rows.get(idFilter);
        if (!row || row.status !== 'approved') {
          return jsonRes([]);
        }
        rows.delete(idFilter);
        return jsonRes([{ pair_code: row.pair_code, encrypted_wmk: row.encrypted_wmk }]);
      }
      return jsonRes([]);
    };

    const created = await createQrLoginChallenge(t0);
    assert.equal(await isQrLoginChallengePending(created.id, t0 + 100), true);
    assert.deepEqual(await pollQrLoginChallenge(created.id, created.secret, t0 + 200), {
      status: 'pending',
    });
    assert.deepEqual(await pollQrLoginChallenge(created.id, 'wrong-secret', t0 + 200), {
      status: 'expired',
    });

    assert.equal(
      await approveQrLoginChallenge(created.id, 'PAIR1234', 'enc-wmk', t0 + 300),
      true
    );
    assert.equal(await isQrLoginChallengePending(created.id, t0 + 350), false);
    assert.equal(
      await approveQrLoginChallenge(created.id, 'PAIR9999', 'enc-wmk-2', t0 + 350),
      false
    );

    assert.deepEqual(await pollQrLoginChallenge(created.id, created.secret, t0 + 400), {
      status: 'approved',
      pairCode: 'PAIR1234',
      encryptedWmk: 'enc-wmk',
    });
    // Already claimed
    assert.deepEqual(await pollQrLoginChallenge(created.id, created.secret, t0 + 500), {
      status: 'expired',
    });
  });

  it('handles atomic claim race and propagates Supabase errors', async () => {
    const t0 = 1_700_000_000_000;
    // Atomic claim race: SELECT sees approved row, DELETE returns []
    activeHandler = ({ method }) => {
      if (method === 'GET') {
        return jsonRes([
          {
            id: 'c1',
            secret: 'sec-1',
            status: 'approved',
            expires_at: new Date(t0 + 60_000).toISOString(),
          },
        ]);
      }
      if (method === 'DELETE') {
        return jsonRes([]);
      }
      return jsonRes([]);
    };
    assert.deepEqual(await pollQrLoginChallenge('c1', 'sec-1', t0), { status: 'expired' });

    // Error paths across all 4 exported functions + claim error
    activeHandler = () => jsonRes({ message: 'db error' }, 500);
    await assert.rejects(() => createQrLoginChallenge(t0), /Failed to create QR challenge/);
    await assert.rejects(() => isQrLoginChallengePending('c1', t0), /Failed to check QR challenge/);
    await assert.rejects(
      () => approveQrLoginChallenge('c1', 'CODE', 'enc', t0),
      /Failed to approve QR challenge/
    );
    await assert.rejects(() => pollQrLoginChallenge('c1', 'sec-1', t0), /Failed to poll QR challenge/);

    // Claim error after successful SELECT
    activeHandler = ({ method }) => {
      if (method === 'GET') {
        return jsonRes([
          {
            id: 'c1',
            secret: 'sec-1',
            status: 'approved',
            expires_at: new Date(t0 + 60_000).toISOString(),
          },
        ]);
      }
      return jsonRes({ message: 'claim failed' }, 500);
    };
    await assert.rejects(
      () => pollQrLoginChallenge('c1', 'sec-1', t0),
      /Failed to claim QR challenge/
    );
  });
});
