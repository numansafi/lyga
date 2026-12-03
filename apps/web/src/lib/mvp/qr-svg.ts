import QRCode from 'qrcode';

export interface QrSvgModel {
  n: number;
  vbMin: number;
  vbSpan: number;
  finders: ReadonlyArray<readonly [number, number]>;
  primaryPath: string;
  accentPath: string;
  badgeXY: number;
  badgeSize: number;
  badgeRadius: number;
  logoTx: number;
  logoTy: number;
  logoScale: number;
}

function isFinderZone(r: number, c: number, n: number): boolean {
  if (r < 7 && c < 7) return true;
  if (r < 7 && c >= n - 7) return true;
  if (r >= n - 7 && c < 7) return true;
  return false;
}

function buildSquircleCellPath(
  c: number,
  r: number,
  up: boolean,
  right: boolean,
  down: boolean,
  left: boolean
): string {
  const rad = 0.28;
  const tl = !up && !left ? rad : 0;
  const tr = !up && !right ? rad : 0;
  const br = !down && !right ? rad : 0;
  const bl = !down && !left ? rad : 0;
  if (!tl && !tr && !br && !bl) {
    return `M${c} ${r}h1v1h-1z`;
  }
  const topEdge = +(1 - tl - tr).toFixed(2);
  const rightEdge = +(1 - tr - br).toFixed(2);
  const bottomEdge = +(1 - br - bl).toFixed(2);
  const leftEdge = +(1 - bl - tl).toFixed(2);
  return (
    `M${+(c + tl).toFixed(2)} ${r}` +
    `h${topEdge}` +
    (tr ? `a${tr} ${tr} 0 0 1 ${tr} ${tr}` : '') +
    `v${rightEdge}` +
    (br ? `a${br} ${br} 0 0 1 -${br} ${br}` : '') +
    `h-${bottomEdge}` +
    (bl ? `a${bl} ${bl} 0 0 1 -${bl} -${bl}` : '') +
    `v-${leftEdge}` +
    (tl ? `a${tl} ${tl} 0 0 1 ${tl} -${tl}` : '') +
    'z'
  );
}

/**
 * Build a branded, high-contrast Lyga QR SVG model (ECC-H, 4-module ISO quiet zone,
 * connected squircle modules that preserve timing/alignment coverage, and centered
 * Lyga emblem cutout sized safely inside ECC-H recovery capacity).
 */
export function buildQrSvgModel(value: string): QrSvgModel | null {
  if (!value) return null;
  const qr = QRCode.create(value, { errorCorrectionLevel: 'H' });
  const n = qr.modules.size;
  const halfCut = Math.min(4, Math.max(3, Math.floor(n * 0.085)));
  const cutMin = Math.floor(n / 2) - halfCut;
  const cutMax = Math.ceil(n / 2) + halfCut - 1;

  const isCutout = (r: number, c: number) =>
    r >= cutMin && r <= cutMax && c >= cutMin && c <= cutMax;

  const isActive = (r: number, c: number) =>
    r >= 0 &&
    c >= 0 &&
    r < n &&
    c < n &&
    !isFinderZone(r, c, n) &&
    !isCutout(r, c) &&
    Boolean(qr.modules.get(r, c));

  const primarySegments: string[] = [];
  const accentSegments: string[] = [];

  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (!isActive(r, c)) continue;

      // Keep timing patterns (row 6 / col 6) as full 1x1 squares for reliable grid locking.
      const isTiming = r === 6 || c === 6;
      const right = isActive(r, c + 1);
      const down = isActive(r + 1, c);
      const left = isActive(r, c - 1);
      const up = isActive(r - 1, c);
      const isolated = !right && !down && !left && !up;

      const target =
        !isTiming && isolated && (r < 5 || r > n - 6 || c < 5 || c > n - 6)
          ? accentSegments
          : primarySegments;

      target.push(
        isTiming ? `M${c} ${r}h1v1h-1z` : buildSquircleCellPath(c, r, up, right, down, left)
      );
    }
  }

  const quietModules = 4;
  const badgeSize = cutMax - cutMin + 1 - 0.5;
  const badgeXY = n / 2 - badgeSize / 2;
  const badgeRadius = badgeSize * 0.28;
  const logoScale = (badgeSize * 0.6) / 160;

  return {
    n,
    vbMin: -quietModules,
    vbSpan: n + quietModules * 2,
    finders: [
      [0, 0],
      [n - 7, 0],
      [0, n - 7],
    ],
    primaryPath: primarySegments.join(''),
    accentPath: accentSegments.join(''),
    badgeXY,
    badgeSize,
    badgeRadius,
    logoTx: n / 2 - 128 * logoScale,
    logoTy: n / 2 - 137 * logoScale,
    logoScale,
  };
}
