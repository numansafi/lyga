import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  handleBatchDownloadUrls,
  MAX_DOWNLOAD_URL_BATCH_IDS,
} from './download-urls-handler.ts';

describe('handleBatchDownloadUrls', () => {
  it('rejects missing, non-array, empty, and oversized id lists with 400', async () => {
    for (const badBody of [null, {}, { ids: 'not-an-array' }, { ids: [] }, { ids: ['  ', 123] }]) {
      const res = await handleBatchDownloadUrls('ws-1', 'dev-1', badBody);
      assert.equal(res.status, 400);
      assert.equal(typeof res.body.error, 'string');
    }

    const tooMany = Array.from(
      { length: MAX_DOWNLOAD_URL_BATCH_IDS + 1 },
      (_, i) => `item-${i}`
    );
    const overLimit = await handleBatchDownloadUrls('ws-1', 'dev-1', { ids: tooMany });
    assert.equal(overLimit.status, 400);
  });

  it('returns 401 when the device is unauthorized', async () => {
    const res = await handleBatchDownloadUrls(
      'ws-1',
      'bad-dev',
      { ids: ['item-1'] },
      {
        getBlobKeys: async () => ({ ok: false, reason: 'unauthorized' }),
      }
    );
    assert.equal(res.status, 401);
  });

  it('deduplicates ids, presigns found blob keys, and sets private no-store headers', async () => {
    let receivedIds: readonly string[] = [];
    const signedKeys: string[] = [];

    const res = await handleBatchDownloadUrls(
      'ws-1',
      'dev-1',
      { ids: ['item-1', 'item-2', 'item-1', ''] },
      {
        getBlobKeys: async (wsId, devId, ids) => {
          assert.equal(wsId, 'ws-1');
          assert.equal(devId, 'dev-1');
          receivedIds = ids;
          return {
            ok: true,
            blobKeys: {
              'item-1': 'ws_1_b1',
              'item-2': 'ws_1_b2',
            },
          };
        },
        signUrl: async (blobKey) => {
          signedKeys.push(blobKey);
          return { url: `https://r2.test/${blobKey}`, mode: 'r2' };
        },
      }
    );

    assert.deepEqual(receivedIds, ['item-1', 'item-2']);
    assert.deepEqual(signedKeys, ['ws_1_b1', 'ws_1_b2']);
    assert.equal(res.status, 200);
    assert.deepEqual(res.headers, { 'Cache-Control': 'private, no-store' });
    assert.deepEqual(res.body, {
      urls: {
        'item-1': { downloadUrl: 'https://r2.test/ws_1_b1', mode: 'r2' },
        'item-2': { downloadUrl: 'https://r2.test/ws_1_b2', mode: 'r2' },
      },
    });
  });
});
