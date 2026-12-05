export interface CipherSealTick {
  x1: string;
  y1: string;
  x2: string;
  y2: string;
  stroke: string;
  strokeWidth: number;
}

const TICK_COUNT = 16;
const CENTER = 32;
const RADIUS_INNER = 25.5;
const RADIUS_OUTER = 29.5;

/** Computes a deterministic 32-bit FNV-1a hash for a normalized handle or email seed. */
export function hashCipherSeed(seed: string): number {
  const normalized = (seed || 'lyga').trim().toLowerCase() || 'lyga';
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Builds 16 radial dial ticks around (32, 32) for the Cipher Seal avatar SVG. */
export function buildCipherSealTicks(seed: string, isPro: boolean): CipherSealTick[] {
  const hash = hashCipherSeed(seed);
  const ticks: CipherSealTick[] = [];

  for (let i = 0; i < TICK_COUNT; i++) {
    const angleDeg = (i * 360) / TICK_COUNT - 90;
    const angleRad = (angleDeg * Math.PI) / 180;
    const x1 = (CENTER + Math.cos(angleRad) * RADIUS_INNER).toFixed(2);
    const y1 = (CENTER + Math.sin(angleRad) * RADIUS_INNER).toFixed(2);
    const x2 = (CENTER + Math.cos(angleRad) * RADIUS_OUTER).toFixed(2);
    const y2 = (CENTER + Math.sin(angleRad) * RADIUS_OUTER).toFixed(2);

    const bit = (hash >> (i % 24)) & 1;
    const isLit = i === 0 ? isPro : bit === 1 && (i % 3 === 1 || i % 5 === 0);

    let stroke = 'rgba(255, 255, 255, 0.14)';
    if (i === 0 && isPro) {
      stroke = '#2dd4bf';
    } else if (isLit) {
      stroke = isPro ? 'rgba(45, 212, 191, 0.72)' : 'rgba(148, 163, 184, 0.65)';
    }

    ticks.push({
      x1,
      y1,
      x2,
      y2,
      stroke,
      strokeWidth: i === 0 && isPro ? 2.4 : 1.7,
    });
  }

  return ticks;
}
