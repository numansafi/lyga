import assert from 'node:assert/strict';
import test from 'node:test';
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
