'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader } from '@mantine/core';
import { ChevronDown, ChevronUp, Minus, Plus, RotateCw } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  PDF_ZOOM_MAX,
  PDF_ZOOM_MIN,
  PDF_ZOOM_STEP,
  type PdfFitMode,
  type PdfRotation,
  computePdfPageViewportScale,
  findCurrentPdfPage,
  rotatePdfClockwise,
  stepPdfZoom,
} from '@/lib/mvp/pdf-preview';
import styles from '@/app/app/Workspace.module.css';

interface PdfPreviewProps {
  url: string;
  fileName?: string;
}

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  containerWidth: number;
  containerHeight: number;
  fitMode: PdfFitMode;
  rotation: PdfRotation;
  zoom: number;
}

function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  containerWidth,
  containerHeight,
  fitMode,
  rotation,
  zoom,
}: PdfPageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || containerWidth <= 0) return;

    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    void (async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const effectiveRotation = (page.rotate + rotation) % 360;
        const baseViewport = page.getViewport({ scale: 1, rotation: effectiveRotation });
        const usableWidth = Math.max(200, containerWidth - 24);
        const usableHeight = Math.max(200, containerHeight - 24);
        const scale = computePdfPageViewportScale({
          pageWidth: baseViewport.width,
          pageHeight: baseViewport.height,
          containerWidth: usableWidth,
          containerHeight: usableHeight,
          fitMode,
          zoom,
          devicePixelRatio: typeof window !== 'undefined' ? window.devicePixelRatio : 1,
        });

        canvas.width = scale.pixelWidth;
        canvas.height = scale.pixelHeight;
        canvas.style.width = `${scale.cssWidth}px`;
        canvas.style.height = `${scale.cssHeight}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx || cancelled) return;

        const renderViewport = page.getViewport({
          scale: scale.renderScale,
          rotation: effectiveRotation,
        });
        renderTask = page.render({
          canvas,
          canvasContext: ctx,
          viewport: renderViewport,
        });
        await renderTask.promise;
      } catch (err) {
        if (cancelled) return;
        const name = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
        if (name === 'RenderingCancelledException') return;
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdfDoc, pageNumber, containerWidth, containerHeight, fitMode, rotation, zoom]);

  return (
    <canvas
      ref={canvasRef}
      data-pdf-page={pageNumber}
      className={styles.pdfPageCanvas}
      aria-label={`Page ${pageNumber}`}
    />
  );
}

export function PdfPreview({ url, fileName }: PdfPreviewProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [fitMode, setFitMode] = useState<PdfFitMode>('width');
  const [rotation, setRotation] = useState<PdfRotation>(0);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const updateSize = () => {
      const nextW = Math.floor(el.clientWidth);
      const nextH = Math.floor(el.clientHeight);
      setContainerSize((prev) =>
        Math.abs(prev.width - nextW) > 2 || Math.abs(prev.height - nextH) > 2
          ? { width: nextW, height: nextH }
          : prev
      );
    };

    updateSize();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let destroyTask: (() => Promise<void>) | null = null;

    setLoading(true);
    setError(null);
    setPdfDoc(null);
    setNumPages(0);
    setCurrentPage(1);
    setZoom(1);
    setFitMode('width');
    setRotation(0);

    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        if (cancelled) return;

        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs',
          import.meta.url
        ).toString();

        const loadingTask = pdfjs.getDocument({ url });
        destroyTask = () => loadingTask.destroy();

        const doc = await loadingTask.promise;
        if (cancelled) {
          await loadingTask.destroy();
          return;
        }

        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setLoading(false);
      } catch {
        if (cancelled) return;
        setError('Could not render PDF preview. Use Save to download the file.');
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (destroyTask) {
        void destroyTask();
      }
    };
  }, [url]);

  const handleScroll = useCallback(() => {
    const container = scrollRef.current;
    if (!container || numPages <= 1) return;
    const canvases = container.querySelectorAll<HTMLCanvasElement>('[data-pdf-page]');
    const offsets = Array.from(canvases).map((canvas) => ({
      pageNumber: Number(canvas.dataset.pdfPage || 1),
      top: canvas.offsetTop - container.offsetTop,
      height: canvas.offsetHeight,
    }));
    const nextPage = findCurrentPdfPage(offsets, container.scrollTop, container.clientHeight);
    setCurrentPage((prev) => (prev === nextPage ? prev : nextPage));
  }, [numPages]);

  const jumpToPage = useCallback(
    (targetPage: number) => {
      const container = scrollRef.current;
      if (!container) return;
      const clamped = Math.max(1, Math.min(numPages, targetPage));
      const target = container.querySelector<HTMLCanvasElement>(`[data-pdf-page="${clamped}"]`);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setCurrentPage(clamped);
      }
    },
    [numPages]
  );

  const toggleFitMode = useCallback(() => {
    setFitMode((prev) => (prev === 'width' ? 'page' : 'width'));
    setZoom(1);
  }, []);

  const zoomPercent = Math.round(zoom * 100);
  const controlsDisabled = loading || Boolean(error);

  return (
    <div className={styles.pdfPreviewWrap} aria-label={fileName || 'PDF preview'}>
      <div className={styles.pdfToolbar}>
        <div className={styles.pdfNavGroup}>
          {numPages > 1 && (
            <button
              type="button"
              className={styles.previewBtn}
              aria-label="Previous page"
              title="Previous page"
              disabled={controlsDisabled || currentPage <= 1}
              onClick={() => jumpToPage(currentPage - 1)}
            >
              <ChevronUp size={14} aria-hidden="true" />
            </button>
          )}
          <span className={styles.previewMetaText}>
            {numPages > 0 ? `${currentPage} / ${numPages}` : 'PDF'}
          </span>
          {numPages > 1 && (
            <button
              type="button"
              className={styles.previewBtn}
              aria-label="Next page"
              title="Next page"
              disabled={controlsDisabled || currentPage >= numPages}
              onClick={() => jumpToPage(currentPage + 1)}
            >
              <ChevronDown size={14} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className={styles.pdfZoomGroup}>
          <button
            type="button"
            className={`${styles.previewBtn} ${fitMode === 'page' ? styles.pdfBtnActive : ''}`}
            aria-pressed={fitMode === 'page'}
            aria-label={fitMode === 'page' ? 'Switch to fit width' : 'Switch to fit page'}
            title={fitMode === 'page' ? 'Fit page active (click for fit width)' : 'Fit whole page'}
            disabled={controlsDisabled}
            onClick={toggleFitMode}
          >
            {fitMode === 'page' ? 'Fit page' : 'Fit width'}
          </button>
          <button
            type="button"
            className={styles.previewBtn}
            aria-label="Rotate 90 degrees clockwise"
            title="Rotate 90°"
            disabled={controlsDisabled}
            onClick={() => setRotation((r) => rotatePdfClockwise(r))}
          >
            <RotateCw size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.previewBtn}
            aria-label="Zoom out"
            title="Zoom out"
            disabled={controlsDisabled || zoom <= PDF_ZOOM_MIN}
            onClick={() => setZoom((z) => stepPdfZoom(z, -PDF_ZOOM_STEP))}
          >
            <Minus size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.previewBtn}
            aria-label="Reset zoom"
            title="Reset zoom (100%)"
            disabled={controlsDisabled || zoom === 1}
            onClick={() => setZoom(1)}
          >
            {zoomPercent}%
          </button>
          <button
            type="button"
            className={styles.previewBtn}
            aria-label="Zoom in"
            title="Zoom in"
            disabled={controlsDisabled || zoom >= PDF_ZOOM_MAX}
            onClick={() => setZoom((z) => stepPdfZoom(z, PDF_ZOOM_STEP))}
          >
            <Plus size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div ref={scrollRef} className={styles.pdfScrollArea} onScroll={handleScroll}>
        {loading ? (
          <div className={styles.darkroomStateCard}>
            <Loader color="#5eead4" size="md" />
            <span>Rendering PDF…</span>
          </div>
        ) : error ? (
          <div className={styles.darkroomStateCard}>
            <span>{error}</span>
          </div>
        ) : pdfDoc && containerSize.width > 0 ? (
          Array.from({ length: numPages }, (_, index) => (
            <PdfPageCanvas
              key={index + 1}
              pdfDoc={pdfDoc}
              pageNumber={index + 1}
              containerWidth={containerSize.width}
              containerHeight={containerSize.height}
              fitMode={fitMode}
              rotation={rotation}
              zoom={zoom}
            />
          ))
        ) : null}
      </div>
    </div>
  );
}
