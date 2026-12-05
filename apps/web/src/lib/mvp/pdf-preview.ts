export const PDF_ZOOM_MIN = 0.5;
export const PDF_ZOOM_MAX = 2.5;
export const PDF_ZOOM_STEP = 0.25;
const MAX_RENDER_DPR = 3;

export interface PdfPageScaleInput {
  pageWidth: number;
  pageHeight: number;
  containerWidth: number;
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

/** Compute fit-to-width CSS and backing canvas dimensions for a PDF page. */
export function computePdfPageViewportScale({
  pageWidth,
  pageHeight,
  containerWidth,
  zoom,
  devicePixelRatio = 1,
}: PdfPageScaleInput): PdfPageScaleResult {
  const safePageW = Number.isFinite(pageWidth) && pageWidth > 0 ? pageWidth : 0;
  const safePageH = Number.isFinite(pageHeight) && pageHeight > 0 ? pageHeight : 0;
  const safeContainerW = Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : 0;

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
  const cssScale = (safeContainerW / safePageW) * safeZoom;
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
