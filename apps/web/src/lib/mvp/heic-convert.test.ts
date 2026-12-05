import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isRasterImageFile,
  isSafeImageThumbDataUrl,
  type DecryptedFeedItem,
} from './feed-selectors.ts';
import {
  convertHeicBlobToJpeg,
  decodeHeicInWorkerOrMainThread,
  exportItemsToZip,
  generateHeicMicroThumbDataUrl,
  generateImageMicroThumbDataUrl,
} from './workspace-blobs.ts';

function makeMediaItem(
  id: string,
  fileName: string,
  mimeType: string,
  sizeBytes = 64
): DecryptedFeedItem {
  return {
    raw: {
      id,
      workspace_id: 'ws-1',
      kind: 'media',
      encrypted_meta: 'm',
      encrypted_body: null,
      blob_key: `ws_1_${id}`,
      size_bytes: sizeBytes,
      chunk_count: 1,
      expires_at: null,
      created_at: '2026-12-05T12:00:00.000Z',
    },
    meta: {
      title: fileName,
      fileName,
      mimeType,
      senderDeviceId: 'dev-1',
    },
    bodyText: null,
  };
}

describe('HEIC conversion & ZIP export', () => {
  it('convertHeicBlobToJpeg normalizes output MIME type and rejects empty/failing conversions', async () => {
    const input = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/heic' });

    const jpg = await convertHeicBlobToJpeg(input, 0.92, async () => {
      return new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], {
        type: 'application/octet-stream',
      });
    });
    assert.equal(jpg.type, 'image/jpeg');
    assert.equal(jpg.size, 4);

    await assert.rejects(
      () =>
        convertHeicBlobToJpeg(input, 0.92, async () => {
          return new Blob([], { type: 'image/jpeg' });
        }),
      /empty file/i
    );

    await assert.rejects(
      () =>
        convertHeicBlobToJpeg(input, 0.92, async () => {
          throw new Error('decode error');
        }),
      /decode error/i
    );
  });

  it('convertHeicBlobToJpeg times out hanging decoders and serializes concurrent calls', async () => {
    const input = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/heic' });

    await assert.rejects(
      () =>
        convertHeicBlobToJpeg(
          input,
          0.92,
          () => new Promise<Blob>(() => undefined),
          25
        ),
      /timed out/i
    );

    let active = 0;
    let maxConcurrent = 0;
    const mkConverter = () => async () => {
      active += 1;
      maxConcurrent = Math.max(maxConcurrent, active);
      await new Promise((r) => setTimeout(r, 15));
      active -= 1;
      return new Blob([new Uint8Array([0xff, 0xd8])], { type: 'image/jpeg' });
    };

    await Promise.all([
      convertHeicBlobToJpeg(input, 0.92, mkConverter(), 1000),
      convertHeicBlobToJpeg(input, 0.92, mkConverter(), 1000),
    ]);
    assert.equal(maxConcurrent, 1);
  });

  it('isSafeImageThumbDataUrl allows small JPEG/WebP data URLs and blocks SVG/HTML/oversized URLs', async () => {
    assert.equal(isSafeImageThumbDataUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
    assert.equal(isSafeImageThumbDataUrl('data:image/webp;base64,UklGRg=='), true);
    assert.equal(isSafeImageThumbDataUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
    assert.equal(isSafeImageThumbDataUrl('data:text/html;base64,PHNjcmlwdD4='), false);
    assert.equal(isSafeImageThumbDataUrl('javascript:alert(1)'), false);
    assert.equal(
      isSafeImageThumbDataUrl(`data:image/jpeg;base64,${'A'.repeat(25_000)}`),
      false
    );

    const nonHeic = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
    assert.equal(await generateHeicMicroThumbDataUrl(nonHeic), undefined);

    assert.equal(isRasterImageFile('photo.jpg', 'image/jpeg'), true);
    assert.equal(isRasterImageFile('shot.HEIC', 'image/heic'), true);
    assert.equal(isRasterImageFile('vector.svg', 'image/svg+xml'), false);
    assert.equal(isRasterImageFile('icon.svg', 'image/png'), false);

    const svgBlob = new Blob([new TextEncoder().encode('<svg/>')], { type: 'image/svg+xml' });
    assert.equal(await generateImageMicroThumbDataUrl(svgBlob), undefined);
  });

  it('convertHeicBlobToJpeg executes high-priority jobs ahead of queued low-priority jobs', async () => {
    const input = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/heic' });
    const order: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const p1 = convertHeicBlobToJpeg(
      input,
      0.92,
      async () => {
        order.push('low-1');
        await firstGate;
        return new Blob([new Uint8Array([0xff, 0xd8])], { type: 'image/jpeg' });
      },
      1000,
      'low'
    );

    // Allow p1 to enter active slot before queueing p2 and p3
    await new Promise((r) => setTimeout(r, 5));

    const p2 = convertHeicBlobToJpeg(
      input,
      0.92,
      async () => {
        order.push('low-2');
        return new Blob([new Uint8Array([0xff, 0xd8])], { type: 'image/jpeg' });
      },
      1000,
      'low'
    );

    const p3 = convertHeicBlobToJpeg(
      input,
      0.92,
      async () => {
        order.push('high-1');
        return new Blob([new Uint8Array([0xff, 0xd8])], { type: 'image/jpeg' });
      },
      1000,
      'high'
    );

    releaseFirst();
    await Promise.all([p1, p2, p3]);
    assert.deepEqual(order, ['low-1', 'high-1', 'low-2']);
  });

  it('convertHeicBlobToJpeg promotes queued low task to high via priorityRef', async () => {
    const input = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/heic' });
    const order: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const p1 = convertHeicBlobToJpeg(
      input,
      0.92,
      async () => {
        order.push('active');
        await firstGate;
        return new Blob([new Uint8Array([0xff, 0xd8])], { type: 'image/jpeg' });
      },
      1000,
      'low'
    );

    await new Promise((r) => setTimeout(r, 5));

    const p2 = convertHeicBlobToJpeg(
      input,
      0.92,
      async () => {
        order.push('still-low');
        return new Blob([new Uint8Array([0xff, 0xd8])], { type: 'image/jpeg' });
      },
      1000,
      'low'
    );

    const priorityRef: { current: 'high' | 'low' } = { current: 'low' };
    const p3 = convertHeicBlobToJpeg(
      input,
      0.92,
      async () => {
        order.push('promoted');
        return new Blob([new Uint8Array([0xff, 0xd8])], { type: 'image/jpeg' });
      },
      1000,
      priorityRef
    );

    priorityRef.current = 'high';
    releaseFirst();
    await Promise.all([p1, p2, p3]);
    assert.deepEqual(order, ['active', 'promoted', 'still-low']);
  });

  it('decodeHeicInWorkerOrMainThread rejects worker decode errors without main-thread fallback, but falls back on worker error event', async () => {
    const input = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/heic' });
    let mainThreadCalls = 0;

    class MockDecodeErrorWorker {
      private listeners = new Map<string, Set<(ev: unknown) => void>>();
      addEventListener(type: string, cb: (ev: unknown) => void) {
        const set = this.listeners.get(type) ?? new Set();
        set.add(cb);
        this.listeners.set(type, set);
      }
      removeEventListener(type: string, cb: (ev: unknown) => void) {
        this.listeners.get(type)?.delete(cb);
      }
      postMessage(msg: { id: number }) {
        queueMicrotask(() => {
          for (const cb of this.listeners.get('message') ?? []) {
            cb({ data: { id: msg.id, ok: false, error: 'corrupt heic stream' } });
          }
        });
      }
      terminate() {}
    }

    await assert.rejects(
      () =>
        decodeHeicInWorkerOrMainThread(input, 0.9, 1000, {
          createWorker: () => new MockDecodeErrorWorker() as unknown as Worker,
          mainThreadFallback: async () => {
            mainThreadCalls += 1;
            return new Blob([new Uint8Array([0xff, 0xd8])], { type: 'image/jpeg' });
          },
        }),
      /corrupt heic stream/
    );
    assert.equal(mainThreadCalls, 0);

    class MockCrashWorker extends MockDecodeErrorWorker {
      override postMessage() {
        queueMicrotask(() => {
          for (const cb of (this as unknown as { listeners: Map<string, Set<(ev: unknown) => void>> }).listeners.get('error') ?? []) {
            cb(new Error('worker crashed'));
          }
        });
      }
    }

    const fallbackOut = await decodeHeicInWorkerOrMainThread(input, 0.9, 1000, {
      createWorker: () => new MockCrashWorker() as unknown as Worker,
      mainThreadFallback: async () => {
        mainThreadCalls += 1;
        return new Blob([new Uint8Array([0xff, 0xd8])], { type: 'image/jpeg' });
      },
    });
    assert.equal(mainThreadCalls, 1);
    assert.equal(fallbackOut.type, 'image/jpeg');
  });

  it('exportItemsToZip converts HEIC items when enabled, deduplicates collisions, and falls back on corrupt HEIC', async () => {
    const dummyKey = {} as CryptoKey;
    const items: DecryptedFeedItem[] = [
      makeMediaItem('1', 'IMG_1001.HEIC', 'image/heic'),
      makeMediaItem('2', 'IMG_1001.jpg', 'image/jpeg'),
      makeMediaItem('3', 'CORRUPT.HEIC', 'image/heic'),
      makeMediaItem('4', 'photo.png', 'image/png'),
    ];

    const blobs = new Map<string, Blob>([
      ['1', new Blob([new TextEncoder().encode('heic-1')], { type: 'image/heic' })],
      ['2', new Blob([new TextEncoder().encode('jpg-existing')], { type: 'image/jpeg' })],
      ['3', new Blob([new TextEncoder().encode('heic-corrupt')], { type: 'image/heic' })],
      ['4', new Blob([new TextEncoder().encode('png-raw')], { type: 'image/png' })],
    ]);

    let capturedZip: Blob | null = null;
    const res = await exportItemsToZip(dummyKey, items, null, {
      convertHeicToJpg: true,
      fetchPlainBlob: async (item) => blobs.get(item.raw.id) ?? null,
      convertHeicBlob: async (blob) => {
        const text = await blob.text();
        if (text === 'heic-corrupt') {
          throw new Error('corrupt heic');
        }
        return new Blob([new TextEncoder().encode(`converted:${text}`)], {
          type: 'image/jpeg',
        });
      },
      onZipReady: (zipBlob) => {
        capturedZip = zipBlob;
      },
    });

    assert.equal(res.ok, true);
    assert.ok(capturedZip);
    const zipText = await (capturedZip as Blob).text();
    assert.ok(zipText.includes('Media/IMG_1001.jpg'));
    assert.ok(zipText.includes('Media/IMG_1001 (2).jpg'));
    assert.ok(zipText.includes('Media/CORRUPT.HEIC'));
    assert.ok(zipText.includes('Media/photo.png'));
    assert.ok(zipText.includes('converted:heic-1'));
    assert.ok(zipText.includes('heic-corrupt'));
  });
});
