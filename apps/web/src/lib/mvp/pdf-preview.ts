export const PDF_ZOOM_MIN = 0.5;
export const PDF_ZOOM_MAX = 2.5;
export const PDF_ZOOM_STEP = 0.25;
const MAX_RENDER_DPR = 3;

export type PdfFitMode = 'width' | 'page';
export type PdfRotation = 0 | 90 | 180 | 270;

export interface PdfPageScaleInput {
  pageWidth: number;
  pageHeight: number;
  containerWidth: number;
  containerHeight?: number;
  fitMode?: PdfFitMode;
  zoom: number;
  devicePixelRatio?: number;
}

export interface PdfPageScaleResult {
  cssScale: number;
  renderScale: number;
  cssWidth: number;
  cssHeight: number;
  pixelWidth: number;
  pixelHeight: number;
}

export interface PdfPageOffset {
  pageNumber: number;
  top: number;
  height: number;
}

/** Clamp and round a PDF zoom multiplier to the supported range. */
export function clampPdfZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  const clamped = Math.min(PDF_ZOOM_MAX, Math.max(PDF_ZOOM_MIN, zoom));
  return Math.round(clamped * 100) / 100;
}

/** Step a PDF zoom multiplier by delta while staying within bounds. */
export function stepPdfZoom(current: number, delta: number): number {
  return clampPdfZoom(current + delta);
}

/** Rotate a PDF page angle 90 degrees clockwise. */
export function rotatePdfClockwise(rotation: number): PdfRotation {
  const normalized = ((Math.round(rotation / 90) * 90 + 90) % 360 + 360) % 360;
  if (normalized === 90 || normalized === 180 || normalized === 270) {
    return normalized;
  }
  return 0;
}

/** Compute fit-to-width or fit-to-page CSS and backing canvas dimensions. */
export function computePdfPageViewportScale({
  pageWidth,
  pageHeight,
  containerWidth,
  containerHeight,
  fitMode = 'width',
  zoom,
  devicePixelRatio = 1,
}: PdfPageScaleInput): PdfPageScaleResult {
  const safePageW = Number.isFinite(pageWidth) && pageWidth > 0 ? pageWidth : 0;
  const safePageH = Number.isFinite(pageHeight) && pageHeight > 0 ? pageHeight : 0;
  const safeContainerW = Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : 0;
  const safeContainerH =
    containerHeight !== undefined && Number.isFinite(containerHeight) && containerHeight > 0
      ? containerHeight
      : 0;

  if (safePageW === 0 || safePageH === 0 || safeContainerW === 0) {
    return {
      cssScale: 1,
      renderScale: 1,
      cssWidth: 1,
      cssHeight: 1,
      pixelWidth: 1,
      pixelHeight: 1,
    };
  }

  const safeZoom = clampPdfZoom(zoom);
  const widthScale = safeContainerW / safePageW;
  const baseScale =
    fitMode === 'page' && safeContainerH > 0
      ? Math.min(widthScale, safeContainerH / safePageH)
      : widthScale;
  const cssScale = baseScale * safeZoom;
  const dpr = Number.isFinite(devicePixelRatio)
    ? Math.min(MAX_RENDER_DPR, Math.max(1, devicePixelRatio))
    : 1;
  const renderScale = cssScale * dpr;

  const cssWidth = Math.max(1, Math.round(safePageW * cssScale));
  const cssHeight = Math.max(1, Math.round(safePageH * cssScale));
  const pixelWidth = Math.max(1, Math.round(safePageW * renderScale));
  const pixelHeight = Math.max(1, Math.round(safePageH * renderScale));

  return {
    cssScale,
    renderScale,
    cssWidth,
    cssHeight,
    pixelWidth,
    pixelHeight,
  };
}

/** Return the 1-based page number nearest the vertical center of the scroll viewport. */
export function findCurrentPdfPage(
  offsets: PdfPageOffset[],
  scrollTop: number,
  viewportHeight: number
): number {
  if (offsets.length === 0) return 1;
  const targetY = scrollTop + Math.max(0, viewportHeight) * 0.4;
  let bestPage = offsets[0].pageNumber;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const page of offsets) {
    const pageCenter = page.top + page.height / 2;
    const distance = Math.abs(pageCenter - targetY);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestPage = page.pageNumber;
    }
  }
  return bestPage;
}
