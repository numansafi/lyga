'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader } from '@mantine/core';
import { Minus, Plus } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  PDF_ZOOM_MAX,
  PDF_ZOOM_MIN,
  PDF_ZOOM_STEP,
  computePdfPageViewportScale,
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
  zoom: number;
}

function PdfPageCanvas({ pdfDoc, pageNumber, containerWidth, zoom }: PdfPageCanvasProps) {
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

        const baseViewport = page.getViewport({ scale: 1 });
        const usableWidth = Math.max(200, containerWidth - 24);
        const scale = computePdfPageViewportScale({
          pageWidth: baseViewport.width,
          pageHeight: baseViewport.height,
          containerWidth: usableWidth,
          zoom,
          devicePixelRatio: typeof window !== 'undefined' ? window.devicePixelRatio : 1,
        });

        canvas.width = scale.pixelWidth;
        canvas.height = scale.pixelHeight;
        canvas.style.width = `${scale.cssWidth}px`;
        canvas.style.height = `${scale.cssHeight}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx || cancelled) return;

        const renderViewport = page.getViewport({ scale: scale.renderScale });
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
  }, [pdfDoc, pageNumber, containerWidth, zoom]);

  return (
    <canvas
      ref={canvasRef}
      className={styles.pdfPageCanvas}
      aria-label={`Page ${pageNumber}`}
    />
  );
}

export function PdfPreview({ url, fileName }: PdfPreviewProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [containerWidth, setContainerWidth] = useState(0);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const updateWidth = () => {
      const next = Math.floor(el.clientWidth);
      setContainerWidth((prev) => (Math.abs(prev - next) > 2 ? next : prev));
    };

    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateWidth);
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
    setZoom(1);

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

  const zoomPercent = Math.round(zoom * 100);

  return (
    <div className={styles.pdfPreviewWrap} aria-label={fileName || 'PDF preview'}>
      <div className={styles.pdfToolbar}>
        <span className={styles.previewMetaText}>
          {numPages > 0 ? `${numPages} ${numPages === 1 ? 'page' : 'pages'}` : 'PDF'}
        </span>
        <div className={styles.pdfZoomGroup}>
          <button
            type="button"
            className={styles.previewBtn}
            aria-label="Zoom out"
            title="Zoom out"
            disabled={loading || Boolean(error) || zoom <= PDF_ZOOM_MIN}
            onClick={() => setZoom((z) => stepPdfZoom(z, -PDF_ZOOM_STEP))}
          >
            <Minus size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.previewBtn}
            aria-label="Reset zoom to fit width"
            title="Fit width (100%)"
            disabled={loading || Boolean(error) || zoom === 1}
            onClick={() => setZoom(1)}
          >
            {zoomPercent}%
          </button>
          <button
            type="button"
            className={styles.previewBtn}
            aria-label="Zoom in"
            title="Zoom in"
            disabled={loading || Boolean(error) || zoom >= PDF_ZOOM_MAX}
            onClick={() => setZoom((z) => stepPdfZoom(z, PDF_ZOOM_STEP))}
          >
            <Plus size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div ref={scrollRef} className={styles.pdfScrollArea}>
        {loading ? (
          <div className={styles.darkroomStateCard}>
            <Loader color="#5eead4" size="md" />
            <span>Rendering PDF…</span>
          </div>
        ) : error ? (
          <div className={styles.darkroomStateCard}>
            <span>{error}</span>
          </div>
        ) : pdfDoc && containerWidth > 0 ? (
          Array.from({ length: numPages }, (_, index) => (
            <PdfPageCanvas
              key={index + 1}
              pdfDoc={pdfDoc}
              pageNumber={index + 1}
              containerWidth={containerWidth}
              zoom={zoom}
            />
          ))
        ) : null}
      </div>
    </div>
  );
}
