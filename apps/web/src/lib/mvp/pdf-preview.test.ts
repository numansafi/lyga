import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampPdfZoom,
  computePdfPageViewportScale,
  stepPdfZoom,
  PDF_ZOOM_MAX,
  PDF_ZOOM_MIN,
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
