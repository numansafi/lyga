import assert from 'node:assert/strict';
import test from 'node:test';
import jsQR from 'jsqr';
import { buildQrSvgModel } from './qr-svg.ts';

function rasterizeQrModelToRgba(model: NonNullable<ReturnType<typeof buildQrSvgModel>>, scale = 4) {
  const span = model.vbSpan;
  const imgSize = span * scale;
  const data = new Uint8ClampedArray(imgSize * imgSize * 4);
  data.fill(255);

  const fillRect = (x: number, y: number, w: number, h: number, r: number, g: number, b: number) => {
    const startX = Math.max(0, Math.round((x - model.vbMin) * scale));
    const startY = Math.max(0, Math.round((y - model.vbMin) * scale));
    const endX = Math.min(imgSize, Math.round((x + w - model.vbMin) * scale));
    const endY = Math.min(imgSize, Math.round((y + h - model.vbMin) * scale));
    for (let py = startY; py < endY; py += 1) {
      for (let px = startX; px < endX; px += 1) {
        const idx = (py * imgSize + px) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }
  };

  for (const [fx, fy] of model.finders) {
    fillRect(fx, fy, 7, 7, 7, 43, 40);
    fillRect(fx + 1, fy + 1, 5, 5, 255, 255, 255);
    fillRect(fx + 2, fy + 2, 3, 3, 7, 43, 40);
  }

  for (const match of model.dataPath.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    const x = Number(match[1]);
    const y = Number(match[2]);
    const w = Number(match[3]);
    fillRect(x, y, w, 1, 7, 43, 40);
  }

  return { data, width: imgSize, height: imgSize };
}

test('buildQrSvgModel returns null for empty input', () => {
  assert.equal(buildQrSvgModel(''), null);
});

test('buildQrSvgModel produces scannable QR matrices for login and pair URLs', () => {
  const urls = [
    'https://dev.uselyga.com/qr-approve?id=0123456789abcdef#k=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'https://uselyga.com/pair?code=ABCDEFGH#wmk=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    `https://dev.uselyga.com/pair?code=${'a'.repeat(32)}#wmk=${'B'.repeat(43)}`,
  ];

  for (const url of urls) {
    const model = buildQrSvgModel(url);
    assert.ok(model);
    assert.equal(model.vbMin, -3);
    assert.equal(model.vbSpan, model.n + 6);
    assert.equal(model.finders.length, 3);

    const raster = rasterizeQrModelToRgba(model, 4);
    const decoded = jsQR(raster.data, raster.width, raster.height);
    assert.equal(decoded?.data, url);
  }
});
