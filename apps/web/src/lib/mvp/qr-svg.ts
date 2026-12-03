import QRCode from 'qrcode';

export interface QrSvgModel {
  n: number;
  vbMin: number;
  vbSpan: number;
  finders: ReadonlyArray<readonly [number, number]>;
  dataPath: string;
}

function isFinderZone(r: number, c: number, n: number): boolean {
  if (r < 7 && c < 7) return true;
  if (r < 7 && c >= n - 7) return true;
  if (r >= n - 7 && c < 7) return true;
  return false;
}

/**
 * Build a high-contrast, spec-compliant QR SVG model (ECC-M, 3-module SVG quiet zone,
 * connected square data modules, and unbroken functional/alignment patterns).
 */
export function buildQrSvgModel(value: string): QrSvgModel | null {
  if (!value) return null;
  const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const segments: string[] = [];

  for (let r = 0; r < n; r += 1) {
    let runStart = -1;
    for (let c = 0; c <= n; c += 1) {
      const active = c < n && !isFinderZone(r, c, n) && Boolean(qr.modules.get(r, c));
      if (active && runStart === -1) {
        runStart = c;
      } else if (!active && runStart !== -1) {
        // Emit horizontal runs as single rectangles to keep paths small and seamless.
        segments.push(`M${runStart} ${r}h${c - runStart}v1h-${c - runStart}z`);
        runStart = -1;
      }
    }
  }

  const quietModules = 3;
  return {
    n,
    vbMin: -quietModules,
    vbSpan: n + quietModules * 2,
    finders: [
      [0, 0],
      [n - 7, 0],
      [0, n - 7],
    ],
    dataPath: segments.join(''),
  };
}
