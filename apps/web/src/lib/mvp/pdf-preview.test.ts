import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PDF_ZOOM_MAX,
  PDF_ZOOM_MIN,
  clampPdfZoom,
  computePdfPageViewportScale,
  findCurrentPdfPage,
  rotatePdfClockwise,
  stepPdfZoom,
} from './pdf-preview.ts';

test('clampPdfZoom clamps within [PDF_ZOOM_MIN, PDF_ZOOM_MAX] and rounds to 2 decimals', () => {
  assert.equal(clampPdfZoom(0.1), PDF_ZOOM_MIN);
  assert.equal(clampPdfZoom(5), PDF_ZOOM_MAX);
  assert.equal(clampPdfZoom(Number.NaN), 1);
  assert.equal(clampPdfZoom(1.256), 1.26);
});

test('stepPdfZoom increments and decrements cleanly within bounds', () => {
  assert.equal(stepPdfZoom(1, 0.25), 1.25);
  assert.equal(stepPdfZoom(1, -0.25), 0.75);
  assert.equal(stepPdfZoom(PDF_ZOOM_MIN, -0.25), PDF_ZOOM_MIN);
  assert.equal(stepPdfZoom(PDF_ZOOM_MAX, 0.25), PDF_ZOOM_MAX);
});

test('computePdfPageViewportScale fits page width to container and scales for HiDPI', () => {
  const result = computePdfPageViewportScale({
    pageWidth: 600,
    pageHeight: 800,
    containerWidth: 900,
    zoom: 1,
    devicePixelRatio: 2,
  });

  assert.equal(result.cssScale, 1.5);
  assert.equal(result.renderScale, 3);
  assert.equal(result.cssWidth, 900);
  assert.equal(result.cssHeight, 1200);
  assert.equal(result.pixelWidth, 1800);
  assert.equal(result.pixelHeight, 2400);
});

test('computePdfPageViewportScale fits whole page when fitMode is page', () => {
  const result = computePdfPageViewportScale({
    pageWidth: 600,
    pageHeight: 800,
    containerWidth: 900,
    containerHeight: 400,
    fitMode: 'page',
    zoom: 1,
    devicePixelRatio: 1,
  });

  assert.equal(result.cssScale, 0.5);
  assert.equal(result.cssWidth, 300);
  assert.equal(result.cssHeight, 400);
});

test('computePdfPageViewportScale caps devicePixelRatio at 3 and guards invalid dimensions', () => {
  const capped = computePdfPageViewportScale({
    pageWidth: 500,
    pageHeight: 500,
    containerWidth: 500,
    zoom: 1,
    devicePixelRatio: 4,
  });
  assert.equal(capped.renderScale, 3);

  const fallback = computePdfPageViewportScale({
    pageWidth: 0,
    pageHeight: 0,
    containerWidth: 0,
    zoom: 1,
  });
  assert.equal(fallback.cssScale, 1);
  assert.equal(fallback.cssWidth, 1);
  assert.equal(fallback.cssHeight, 1);
});

test('rotatePdfClockwise cycles 0 -> 90 -> 180 -> 270 -> 0', () => {
  assert.equal(rotatePdfClockwise(0), 90);
  assert.equal(rotatePdfClockwise(90), 180);
  assert.equal(rotatePdfClockwise(180), 270);
  assert.equal(rotatePdfClockwise(270), 0);
});

test('findCurrentPdfPage selects the page nearest the viewport center', () => {
  const pages = [
    { pageNumber: 1, top: 0, height: 500 },
    { pageNumber: 2, top: 512, height: 500 },
    { pageNumber: 3, top: 1024, height: 500 },
  ];

  assert.equal(findCurrentPdfPage(pages, 0, 400), 1);
  assert.equal(findCurrentPdfPage(pages, 450, 400), 2);
  assert.equal(findCurrentPdfPage(pages, 950, 400), 3);
  assert.equal(findCurrentPdfPage([], 0, 400), 1);
});
