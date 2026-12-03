import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseHttpByteRange, planChunkSlices } from './range-stream.ts';

describe('range-stream', () => {
  it('parses explicit, open-ended, suffix, and invalid Range headers', () => {
    const total = 40 * 1024 * 1024;
    assert.deepEqual(parseHttpByteRange('bytes=0-1023', total), { start: 0, end: 1023 });
    assert.deepEqual(parseHttpByteRange('bytes=0-', total, 2048), { start: 0, end: 2047 });
    assert.deepEqual(parseHttpByteRange('bytes=-500', total), {
      start: total - 500,
      end: total - 1,
    });
    assert.deepEqual(parseHttpByteRange(null, total, 1024), { start: 0, end: 1023 });
    assert.equal(parseHttpByteRange(`bytes=${total}-`, total), null);
    assert.equal(parseHttpByteRange('bytes=200-100', total), null);
    assert.equal(parseHttpByteRange('items=0-5', total), null);
    assert.deepEqual(
      parseHttpByteRange('bytes=0-500000000', 600 * 1024 * 1024, 2 * 1024 * 1024, 8 * 1024 * 1024),
      { start: 0, end: 8 * 1024 * 1024 - 1 }
    );
  });

  it('plans chunk slices across chunk boundaries', () => {
    const chunkSize = 16 * 1024 * 1024;
    const start = chunkSize - 512;
    const end = chunkSize + 1023;
    const slices = planChunkSlices(start, end, chunkSize);
    assert.deepEqual(slices, [
      { chunkIndex: 0, sliceStart: chunkSize - 512, sliceEnd: chunkSize },
      { chunkIndex: 1, sliceStart: 0, sliceEnd: 1024 },
    ]);
  });
});
