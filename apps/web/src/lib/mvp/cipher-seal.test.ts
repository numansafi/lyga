import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCipherSealTicks, hashCipherSeed } from './cipher-seal.ts';

test('buildCipherSealTicks always returns 16 ticks', () => {
  assert.equal(buildCipherSealTicks('numan.safi96', true).length, 16);
  assert.equal(buildCipherSealTicks('', false).length, 16);
});

test('hashCipherSeed and buildCipherSealTicks normalize casing and whitespace', () => {
  assert.equal(hashCipherSeed('Numan.Safi96 '), hashCipherSeed('numan.safi96'));
  assert.deepEqual(
    buildCipherSealTicks('Numan.Safi96 ', true),
    buildCipherSealTicks('numan.safi96', true)
  );
});

test('12-o-clock tick reflects Pro vs Free plan status', () => {
  const proTicks = buildCipherSealTicks('numan.safi96', true);
  const freeTicks = buildCipherSealTicks('numan.safi96', false);

  assert.equal(proTicks[0]?.stroke, '#2dd4bf');
  assert.equal(proTicks[0]?.strokeWidth, 2.4);

  assert.equal(freeTicks[0]?.stroke, 'rgba(255, 255, 255, 0.14)');
  assert.equal(freeTicks[0]?.strokeWidth, 1.7);
});

test('different handles produce different tick highlight patterns', () => {
  const a = buildCipherSealTicks('numan.safi96', true).map((t) => t.stroke);
  const b = buildCipherSealTicks('alexander.montgomery96', true).map((t) => t.stroke);
  assert.notDeepEqual(a, b);
});
