import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('../../apps/web/node_modules/@playwright/test');

const ROOT_DIR = path.resolve(import.meta.dirname, '../..');
const WEB_DIR = path.join(ROOT_DIR, 'apps/web');
const CAPTURES_DIR = path.join(import.meta.dirname, 'public/captures');
const TMP_DIR = path.join(os.tmpdir(), 'lyga-showcase-capture');
const MVP_JSON_PATH = path.join(TMP_DIR, 'mvp.json');
const PORT = 3106;
const BASE_URL = `http://localhost:${PORT}`;

const HEIC_SAMPLE_URL =
  'https://raw.githubusercontent.com/strukturag/libheif/master/examples/example.heic';
const REMOTION_FFMPEG_PATH = path.join(
  import.meta.dirname,
  'node_modules/@remotion/compositor-win32-x64-msvc/ffmpeg.exe'
);
const ONLY_SLUG =
  process.argv.find((arg) => arg.startsWith('--only='))?.slice('--only='.length) || null;

function killProcessTree(pid) {
  if (!pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // ignore
      }
    }
  }
}

async function waitForServer(url, serverProc, timeoutMs = 90_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (serverProc.exitCode !== null) {
      throw new Error(`Capture server exited early with code ${serverProc.exitCode}`);
    }
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for capture server at ${url}`);
}

async function ensureHeicSample(destPath) {
  const res = await fetch(HEIC_SAMPLE_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch real HEIC sample: HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  await fs.writeFile(destPath, buf);
  return buf;
}

async function installDemoChrome(page, { mockFolder = false } = {}) {
  await page.addInitScript(
    ({ enableMockFolder }) => {
      // 1. Hide Next.js dev indicator / overlays
      const injectStyle = () => {
        if (document.getElementById('__lyga-demo-style')) return;
        const target = document.head || document.documentElement;
        if (!target) return;
        const style = document.createElement('style');
        style.id = '__lyga-demo-style';
        style.textContent = `
          nextjs-portal,
          #__next-build-watcher,
          [data-nextjs-toast],
          [data-nextjs-dialog-overlay] {
            display: none !important;
            opacity: 0 !important;
            visibility: hidden !important;
          }
          * { caret-color: #5eead4 !important; }
        `;
        target.appendChild(style);
      };
      injectStyle();

      // 2. Render crisp 30px visible pointer + dual-ring click ripple inside recorded viewport
      const ensureCursor = () => {
        injectStyle();
        // Rewrite localhost capture origin in Shareable link UI to clean production URL
        const shareLinkEls = document.querySelectorAll('[aria-label="Shareable encrypted link"]');
        for (const el of shareLinkEls) {
          if (typeof el.title === 'string' && el.title.includes('localhost:3106')) {
            el.title = el.title.replace(/(?:https?:\/\/)?localhost:3106/g, 'https://uselyga.com');
          }
          if ('value' in el && typeof el.value === 'string' && el.value.includes('localhost:3106')) {
            el.value = el.value.replace(/(?:https?:\/\/)?localhost:3106/g, 'https://uselyga.com');
          }
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          let node = walker.nextNode();
          while (node) {
            if (node.nodeValue && node.nodeValue.includes('localhost:3106')) {
              node.nodeValue = node.nodeValue.replace(/(?:https?:\/\/)?localhost:3106/g, 'uselyga.com');
            }
            node = walker.nextNode();
          }
        }
        if (!document.body || document.getElementById('__lyga-demo-cursor')) return;
        const cursor = document.createElement('div');
        cursor.id = '__lyga-demo-cursor';
        cursor.style.cssText = [
          'position: fixed',
          'left: -48px',
          'top: -48px',
          'width: 30px',
          'height: 30px',
          'pointer-events: none',
          'z-index: 2147483647',
          'transform: translate3d(0,0,0)',
          'transition: transform 90ms ease-out',
          'filter: drop-shadow(0 4px 10px rgba(0, 0, 0, 0.6))',
        ].join(';');
        cursor.innerHTML = `<svg width="30" height="30" viewBox="0 0 24 24" fill="none">
          <path d="M4 2.5L19.5 11.5L12.3 13.4L9.2 20.5L4 2.5Z" fill="#ffffff" stroke="#0a0f0e" stroke-width="1.5" stroke-linejoin="round"/>
        </svg>`;
        document.body.appendChild(cursor);

        let lastX = -48;
        let lastY = -48;
        window.addEventListener(
          'mousemove',
          (e) => {
            lastX = e.clientX;
            lastY = e.clientY;
            cursor.style.left = `${lastX}px`;
            cursor.style.top = `${lastY}px`;
          },
          true
        );
        window.addEventListener(
          'mousedown',
          () => {
            cursor.style.transform = 'scale(0.84)';
            for (const [delayMs, scaleEnd] of [
              [0, 3.2],
              [65, 2.2],
            ]) {
              setTimeout(() => {
                const ring = document.createElement('div');
                ring.style.cssText = [
                  'position: fixed',
                  `left: ${lastX}px`,
                  `top: ${lastY}px`,
                  'width: 16px',
                  'height: 16px',
                  'margin-left: -8px',
                  'margin-top: -8px',
                  'border-radius: 999px',
                  'border: 2px solid #5eead4',
                  'pointer-events: none',
                  'z-index: 2147483646',
                  'opacity: 0.92',
                  'transform: scale(0.65)',
                  'transition: transform 360ms cubic-bezier(0.22,1,0.36,1), opacity 360ms ease-out',
                ].join(';');
                document.body.appendChild(ring);
                requestAnimationFrame(() => {
                  ring.style.transform = `scale(${scaleEnd})`;
                  ring.style.opacity = '0';
                });
                setTimeout(() => ring.remove(), 400);
              }, delayMs);
            }
          },
          true
        );
        window.addEventListener(
          'mouseup',
          () => {
            cursor.style.transform = 'scale(1)';
          },
          true
        );
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', ensureCursor, { once: true });
      } else {
        ensureCursor();
      }
      setInterval(ensureCursor, 120);

      // 3. Mock File System Access directory picker when demoing folder auto-save
      if (enableMockFolder) {
        const files = {};
        window.__lygaMockFolderFiles = files;
        const mockDirHandle = {
          name: 'Lyga',
          queryPermission: async () => 'granted',
          requestPermission: async () => 'granted',
          getFileHandle: async (fileName, opts) => {
            if (!opts?.create && !(fileName in files)) {
              throw new DOMException('File not found', 'NotFoundError');
            }
            return {
              createWritable: async () => {
                let totalBytes = 0;
                return {
                  write: async (data) => {
                    totalBytes += data?.byteLength ?? data?.size ?? 0;
                  },
                  close: async () => {
                    files[fileName] = totalBytes;
                  },
                  abort: async () => {
                    totalBytes = 0;
                  },
                };
              },
            };
          },
        };
        window.showDirectoryPicker = async () => mockDirHandle;
      }
    },
    { enableMockFolder: mockFolder }
  );
}

let cursorPos = { x: 640, y: 360 };

async function moveCursorSmoothly(page, targetX, targetY, steps = 24) {
  const startX = cursorPos.x;
  const startY = cursorPos.y;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const x = startX + (targetX - startX) * ease;
    const y = startY + (targetY - startY) * ease;
    await page.mouse.move(x, y);
    await page.waitForTimeout(14);
  }
  cursorPos = { x: targetX, y: targetY };
}

async function smoothHover(page, locator) {
  await locator.waitFor({ state: 'visible', timeout: 15_000 });
  const box = await locator.boundingBox();
  if (!box) throw new Error('Target element has no bounding box');
  await moveCursorSmoothly(page, box.x + box.width / 2, box.y + box.height / 2, 22);
}

async function pageMouseClickCurrent(page) {
  await page.mouse.down();
  await page.waitForTimeout(70);
  await page.mouse.up();
}

async function smoothClick(page, locator) {
  await smoothHover(page, locator);
  await page.waitForTimeout(110);
  await pageMouseClickCurrent(page);
}

async function readWmkFromIndexedDb(page, workspaceId) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const wmk = await page.evaluate(
      (wsId) =>
        new Promise((resolve) => {
          const req = indexedDB.open('lyga_e2ee_keys', 1);
          req.onerror = () => resolve(null);
          req.onsuccess = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains('workspace_keys')) {
              db.close();
              resolve(null);
              return;
            }
            const tx = db.transaction('workspace_keys', 'readonly');
            const getReq = tx.objectStore('workspace_keys').get(wsId);
            getReq.onsuccess = () => {
              db.close();
              const val = getReq.result;
              resolve(typeof val === 'string' ? val : val?.wmk ?? null);
            };
            getReq.onerror = () => {
              db.close();
              resolve(null);
            };
          };
        }),
      workspaceId
    );
    if (wmk) return wmk;
    await page.waitForTimeout(200);
  }
  throw new Error(`Could not read WMK for workspace ${workspaceId}`);
}

async function uploadFromPage(page, { name, mimeType, buffer }) {
  const fileInput = page.locator('input[type="file"]').first();
  await fileInput.waitFor({ state: 'attached', timeout: 10_000 });
  await page.waitForTimeout(600);
  await fileInput.setInputFiles({ name, mimeType, buffer });
  const targetText = page.getByText(name, { exact: true }).first();
  try {
    await targetText.waitFor({ state: 'visible', timeout: 6000 });
  } catch {
    // Retry once in case async IndexedDB cryptoKey hydration finished slightly after attach
    await page.waitForTimeout(500);
    await fileInput.setInputFiles({ name, mimeType, buffer });
    try {
      await targetText.waitFor({ state: 'visible', timeout: 15_000 });
    } catch (err) {
      const bodyText = await page.evaluate(() => document.body.innerText.slice(0, 600)).catch(() => '');
      throw new Error(`Upload "${name}" did not appear. Page text:\n${bodyText}\nOriginal: ${err.message}`);
    }
  }
}

async function patchLocalWorkspace({
  workspaceId,
  phoneDeviceId,
  desktopDeviceId,
}) {
  const raw = await fs.readFile(MVP_JSON_PATH, 'utf8');
  const data = JSON.parse(raw);
  const ws = data.workspaces?.find((w) => w.id === workspaceId);
  if (ws) {
    ws.plan = 'pro';
    ws.max_devices = 5;
    ws.storage_limit_bytes = 100 * 1024 * 1024 * 1024;
  }
  const phoneDev = data.devices?.find((d) => d.id === phoneDeviceId);
  if (phoneDev) phoneDev.label = 'My Phone';
  const desktopDev = data.devices?.find((d) => d.id === desktopDeviceId);
  if (desktopDev) desktopDev.label = 'This browser';
  await fs.writeFile(MVP_JSON_PATH, JSON.stringify(data, null, 2), 'utf8');
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  let crc = 0xffffffff;
  for (let i = 0; i < body.length; i++) {
    crc = CRC_TABLE[(crc ^ body[i]) & 0xff] ^ (crc >>> 8);
  }
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 0);
  return Buffer.concat([len, body, crcBuf]);
}

function encodeRgbPng(width, height, scanlinesBuf) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const idat = zlib.deflateSync(scanlinesBuf, { level: 1 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

async function ensureMovSample(destPath) {
  const ffmpegBin = fsSync.existsSync(REMOTION_FFMPEG_PATH) ? REMOTION_FFMPEG_PATH : 'ffmpeg';
  const w = 480;
  const h = 270;
  const totalFrames = 120; // 4s seamless loop @ 30fps
  const rowStride = 1 + w * 3;
  const scanlines = Buffer.alloc(h * rowStride);
  const pngChunks = [];

  // Render an atmospheric sunset-to-teal coastal motion clip as PNG stream
  for (let f = 0; f < totalFrames; f++) {
    const phase = (f / totalFrames) * Math.PI * 2;
    const sunCx = w * (0.64 + 0.08 * Math.sin(phase));
    const sunCy = h * (0.36 + 0.03 * Math.cos(phase));

    for (let y = 0; y < h; y++) {
      const ny = y / h;
      const horizonDist = Math.abs(ny - 0.56);
      const isWater = ny >= 0.56;
      const waveShift = isWater ? Math.sin(ny * 42 - phase * 2) * 14 : 0;
      const rowOffset = y * rowStride;
      scanlines[rowOffset] = 0; // filter None

      for (let x = 0; x < w; x++) {
        const nx = x / w;
        const dx = x - sunCx + waveShift * 0.6;
        const dy = (y - sunCy) * (isWater ? 0.55 : 1.0);
        const sunGlow = Math.exp(-(dx * dx + dy * dy) / (isWater ? 5200 : 3800));
        const shimmer = isWater
          ? Math.max(0, Math.sin(nx * 24 + ny * 30 - phase * 3)) * Math.exp(-horizonDist * 7) * 0.45
          : 0;
        const ridge =
          !isWater &&
          ny >
            0.47 -
              0.055 * Math.sin(nx * 5.2 + 0.6) -
              0.025 * Math.cos(nx * 11.4);

        let r = 10 + 18 * ny + sunGlow * 225 + shimmer * 90;
        let g = 34 + 66 * (1 - Math.abs(ny - 0.52)) + sunGlow * 175 + shimmer * 195;
        let b = 46 + 80 * (1 - ny * 0.5) + sunGlow * 125 + shimmer * 175;

        if (ridge) {
          r *= 0.24;
          g *= 0.28;
          b *= 0.34;
        } else if (isWater) {
          r *= 0.72;
          g *= 0.94;
          b *= 0.96;
        }

        const px = rowOffset + 1 + x * 3;
        scanlines[px] = Math.max(0, Math.min(255, r | 0));
        scanlines[px + 1] = Math.max(0, Math.min(255, g | 0));
        scanlines[px + 2] = Math.max(0, Math.min(255, b | 0));
      }
    }
    pngChunks.push(encodeRgbPng(w, h, scanlines));
  }

  const res = spawnSync(
    ffmpegBin,
    [
      '-y',
      '-f',
      'image2pipe',
      '-c:v',
      'png',
      '-framerate',
      '30',
      '-i',
      'pipe:0',
      '-vf',
      'scale=1280:720:flags=bicubic',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      destPath,
    ],
    { input: Buffer.concat(pngChunks), maxBuffer: 64 * 1024 * 1024 }
  );

  if (res.status !== 0 || !fsSync.existsSync(destPath)) {
    throw new Error(
      `Failed to generate playable H.264 .MOV sample with ffmpeg (exit ${res.status}): ${res.stderr?.toString() || ''}`
    );
  }
  return fs.readFile(destPath);
}

async function resetLocalWorkspaceData() {
  for (const entry of await fs.readdir(TMP_DIR).catch(() => [])) {
    if (entry === 'Studio_Shot.HEIC' || entry === 'IMG_4092.MOV' || entry.startsWith('raw-')) {
      continue;
    }
    await fs.rm(path.join(TMP_DIR, entry), { recursive: true, force: true }).catch(() => {});
  }
}

async function measureBox(locator, padPx = 8, viewportW = 1280, viewportH = 720) {
  const box = await locator.boundingBox();
  if (!box) return { x: 0.2, y: 0.2, width: 0.3, height: 0.15 };
  const clamp01 = (v) => Math.max(0, Math.min(1, Number(v.toFixed(4))));
  const x = clamp01((box.x - padPx) / viewportW);
  const y = clamp01((box.y - padPx) / viewportH);
  const right = clamp01((box.x + box.width + padPx) / viewportW);
  const bottom = clamp01((box.y + box.height + padPx) / viewportH);
  return {
    x,
    y,
    width: Math.max(0.02, Number((right - x).toFixed(4))),
    height: Math.max(0.02, Number((bottom - y).toFixed(4))),
  };
}

async function preparePairedSession(
  browser,
  slug,
  {
    seedFn,
    mockFolder = false,
    desktopViewport = { width: 1280, height: 720 },
    deviceScaleFactor = 1,
    recordPhone = false,
    openQrInitially = false,
  } = {}
) {
  await resetLocalWorkspaceData();
  const email = 'alex@uselyga.com';

  // 1. Phone context creates the workspace & key first
  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phonePage = await phoneCtx.newPage();
  await phonePage.goto(`${BASE_URL}/login`);
  const auth1 = await phonePage.request.post(`${BASE_URL}/api/auth/session`, {
    data: { devEmail: email },
  });
  if (auth1.status() !== 200) throw new Error(`Phone auth failed: ${auth1.status()}`);
  await phonePage.goto(`${BASE_URL}/app`);
  await phonePage.getByLabel('Send a note, link, or file').waitFor({ state: 'visible', timeout: 20_000 });

  const phoneWs = await (await phonePage.request.get(`${BASE_URL}/api/mvp/workspace`)).json();
  const workspaceId = phoneWs.workspace?.id;
  const phoneDeviceId = phoneWs.deviceId;
  await readWmkFromIndexedDb(phonePage, workspaceId);

  // 2. Setup desktop context signs in & unlocks via real 1-Tap device approval
  const setupCtx = await browser.newContext({ viewport: desktopViewport });
  const setupPage = await setupCtx.newPage();
  setupPage.on('pageerror', (e) => console.error(`[setup:${slug}:pageerror]`, e.message));
  setupPage.on('console', (m) => {
    if (m.type() === 'error') console.error(`[setup:${slug}:console]`, m.text());
  });
  await setupPage.goto(`${BASE_URL}/login`);
  const auth2 = await setupPage.request.post(`${BASE_URL}/api/auth/session`, {
    data: { devEmail: email },
  });
  if (auth2.status() !== 200) throw new Error(`Desktop auth failed: ${auth2.status()}`);
  await setupPage.goto(`${BASE_URL}/app`);

  const approveRequestBtn = setupPage.getByRole('button', { name: 'Approve from paired device' });
  await approveRequestBtn.waitFor({ state: 'visible', timeout: 20_000 });
  await approveRequestBtn.click();

  await phonePage.bringToFront();
  await phonePage.evaluate(() => window.dispatchEvent(new Event('focus')));
  const phoneApproveBtn = phonePage.getByRole('button', { name: 'Approve' });
  await phoneApproveBtn.waitFor({ state: 'visible', timeout: 15_000 });
  await phoneApproveBtn.click();

  await setupPage.bringToFront();
  await setupPage.getByText("This device doesn't have your encryption key yet").waitFor({
    state: 'detached',
    timeout: 15_000,
  });

  const desktopWs = await (await setupPage.request.get(`${BASE_URL}/api/mvp/workspace`)).json();
  const desktopDeviceId = desktopWs.deviceId;

  // Upgrade to Pro & set crisp labels: "My Phone" & "This browser"
  await patchLocalWorkspace({ workspaceId, phoneDeviceId, desktopDeviceId });
  await setupPage.reload();
  await setupPage.getByText('My Phone', { exact: true }).first().waitFor({
    state: 'visible',
    timeout: 15_000,
  });
  await setupPage.waitForTimeout(600);

  if (seedFn) {
    await seedFn({ phonePage, setupPage });
  }

  const storageState = await setupCtx.storageState({ indexedDB: true });
  await setupCtx.close();

  let activePhoneCtx = phoneCtx;
  let activePhonePage = phonePage;
  let recordPhoneCtx = null;
  let phoneRecordStartMs = null;

  if (recordPhone) {
    await phonePage.reload();
    await phonePage.getByLabel('Send a note, link, or file').waitFor({ state: 'visible', timeout: 20_000 });
    const phoneStorageState = await phoneCtx.storageState({ indexedDB: true });
    await phoneCtx.close();

    const rawPhoneVideoDir = path.join(TMP_DIR, `raw-${slug}-phone`);
    await fs.mkdir(rawPhoneVideoDir, { recursive: true });
    recordPhoneCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor,
      storageState: phoneStorageState,
      hasTouch: true,
      isMobile: true,
      recordVideo: {
        dir: rawPhoneVideoDir,
        size: {
          width: 390 * deviceScaleFactor,
          height: 844 * deviceScaleFactor,
        },
      },
    });
    phoneRecordStartMs = Date.now();
    activePhoneCtx = recordPhoneCtx;
    activePhonePage = await recordPhoneCtx.newPage();
    activePhonePage.on('pageerror', (e) => console.error(`[phone:${slug}:pageerror]`, e.message));
    await installDemoChrome(activePhonePage, { mockFolder: false });
    await activePhonePage.goto(`${BASE_URL}/app`);
    await activePhonePage.getByLabel('Send a note, link, or file').waitFor({
      state: 'visible',
      timeout: 20_000,
    });
    await activePhonePage.getByRole('heading', { level: 1, name: 'My Lyga' }).waitFor({
      state: 'visible',
      timeout: 15_000,
    });
    await activePhonePage.waitForTimeout(600);
  }

  // 3. Recording desktop context (isolated video recording)
  const rawVideoDir = path.join(TMP_DIR, `raw-${slug}`);
  await fs.mkdir(rawVideoDir, { recursive: true });
  const recordCtx = await browser.newContext({
    viewport: desktopViewport,
    deviceScaleFactor,
    storageState,
    acceptDownloads: true,
    recordVideo: {
      dir: rawVideoDir,
      size: {
        width: desktopViewport.width * deviceScaleFactor,
        height: desktopViewport.height * deviceScaleFactor,
      },
    },
  });

  const recordStartMs = Date.now();
  const recordPage = await recordCtx.newPage();
  recordPage.on('pageerror', (e) => console.error(`[record:${slug}:pageerror]`, e.message));
  recordPage.on('console', (m) => {
    if (m.type() === 'error') console.error(`[record:${slug}:console]`, m.text());
  });
  cursorPos = { x: Math.round(desktopViewport.width * 0.5), y: Math.round(desktopViewport.height * 0.5) };
  await installDemoChrome(recordPage, { mockFolder });

  await recordPage.goto(`${BASE_URL}/app`);
  await recordPage.getByRole('heading', { level: 1, name: 'My Lyga' }).waitFor({
    state: 'visible',
    timeout: 20_000,
  });
  // Ensure clean loaded devices list before starting trim window
  await recordPage.getByText('My Phone', { exact: true }).first().waitFor({
    state: 'visible',
    timeout: 15_000,
  });

  if (openQrInitially) {
    const addDeviceBtn = recordPage.locator('button[aria-label*="Add another device"]').first();
    if (await addDeviceBtn.isVisible().catch(() => false)) {
      const expanded = await addDeviceBtn.getAttribute('aria-expanded');
      if (expanded !== 'true') {
        await addDeviceBtn.click();
      }
      await recordPage
        .getByText("Scan with your phone's camera", { exact: true })
        .waitFor({ state: 'visible', timeout: 10_000 });
    }
  }

  await recordPage.mouse.move(cursorPos.x, cursorPos.y);
  await recordPage.waitForTimeout(350);

  const readyAtMs = Date.now();
  const readyMs = readyAtMs - recordStartMs;
  const phoneReadyMs = phoneRecordStartMs !== null ? readyAtMs - phoneRecordStartMs : null;
  const relFrame = () => Math.max(0, Math.round(((Date.now() - readyAtMs) / 1000) * 30));

  return {
    phoneCtx: activePhoneCtx,
    phonePage: activePhonePage,
    recordCtx,
    recordPage,
    recordStartMs,
    readyMs,
    relFrame,
    async finalize(posterFrameChoice, extra = {}) {
      const totalMs = Date.now() - recordStartMs;
      const videoHandle = recordPage.video();
      const phoneVideoHandle = recordPhoneCtx ? activePhonePage.video() : null;
      await recordCtx.close();
      await activePhoneCtx.close();

      const recordedPath = await videoHandle.path();
      const destWebm = path.join(CAPTURES_DIR, `${slug}.webm`);
      await fs.copyFile(recordedPath, destWebm);

      let phoneExtra = {};
      if (phoneVideoHandle) {
        const recordedPhonePath = await phoneVideoHandle.path();
        const destPhoneWebm = path.join(CAPTURES_DIR, `${slug}-phone.webm`);
        await fs.copyFile(recordedPhonePath, destPhoneWebm);
        phoneExtra = {
          phoneVideoPath: `captures/${slug}-phone.webm`,
          phoneStartFrame: Math.max(0, Math.round(((phoneReadyMs ?? readyMs) / 1000) * 30)),
        };
      }

      const startFrame = Math.max(0, Math.round((readyMs / 1000) * 30));
      const trimmedDurationFrames = Math.max(90, Math.round(((totalMs - readyMs) / 1000) * 30) - 4);
      const posterFrame = Math.min(trimmedDurationFrames - 10, Math.max(15, posterFrameChoice));

      return {
        videoPath: `captures/${slug}.webm`,
        startFrame,
        durationInFrames: trimmedDurationFrames,
        posterFrame,
        ...phoneExtra,
        ...extra,
      };
    },
  };
}

async function run() {
  await fs.rm(TMP_DIR, { recursive: true, force: true });
  await fs.mkdir(TMP_DIR, { recursive: true });
  await fs.mkdir(CAPTURES_DIR, { recursive: true });

  console.log('Downloading real example.heic sample...');
  const heicBuffer = await ensureHeicSample(path.join(TMP_DIR, 'Studio_Shot.HEIC'));
  console.log('Generating playable H.264 IMG_4092.MOV sample...');
  const movBuffer = await ensureMovSample(path.join(TMP_DIR, 'IMG_4092.MOV'));
  const pdfBuffer = Buffer.concat([
    Buffer.from('%PDF-1.4\n%Lyga Demo\n', 'utf8'),
    Buffer.alloc(120 * 1024, 0x20),
  ]);

  console.log(`Starting isolated local capture Next.js server on ${BASE_URL}...`);
  const captureDistDir = path.join(WEB_DIR, '.next-capture');
  await fs.rm(captureDistDir, { recursive: true, force: true }).catch(() => {});

  const devEnv = {
    ...process.env,
    NODE_ENV: 'development',
    NEXT_DIST_DIR: '.next-capture',
    NEXT_PUBLIC_SUPABASE_URL: '',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: '',
    SUPABASE_SERVICE_ROLE_KEY: '',
    NEXT_PUBLIC_POSTHOG_KEY: '',
    LYGA_LOCAL_MODE: 'true',
    LYGA_MVP_DIR: TMP_DIR,
    LYGA_SESSION_SECRET: 'showcase-capture-secret-32-chars',
  };

  const cmd = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
  const serverProc = spawn(cmd, ['exec', 'next', 'dev', '-p', String(PORT)], {
    cwd: WEB_DIR,
    env: devEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
  });

  serverProc.stderr.on('data', (chunk) => {
    const text = chunk.toString();
    process.stderr.write(`[next-capture:err] ${text}`);
  });

  let manifest = {};
  const manifestPath = path.join(CAPTURES_DIR, 'manifest.json');
  if (ONLY_SLUG && fsSync.existsSync(manifestPath)) {
    try {
      manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    } catch {
      manifest = {};
    }
  }
  let browser;

  try {
    await waitForServer(`${BASE_URL}/login`, serverProc);
    console.log('Capture server ready. Launching real Chrome...');

    try {
      browser = await chromium.launch({ channel: 'chrome', headless: true });
    } catch (chromeErr) {
      console.warn(
        'Failed to launch channel:chrome, falling back to Playwright Chromium:',
        chromeErr?.message || chromeErr
      );
      browser = await chromium.launch({ headless: true });
    }

    // 1. Overview (1:1 Dual-device: 1280x720 Desktop + 390x844 Phone):
    // 0-3s QR open -> 3-6s Phone drops IMG_4092.MOV -> 6-12s plays full-res in preview & copies Drop Link
    if (!ONLY_SLUG || ONLY_SLUG === 'overview') {
      console.log('Recording Scenario 1: overview (1:1 1280x720 + 390x844)...');
      const session = await preparePairedSession(browser, 'overview', {
        desktopViewport: { width: 1280, height: 720 },
        deviceScaleFactor: 1,
        recordPhone: true,
        openQrInitially: true,
        seedFn: async ({ phonePage, setupPage }) => {
          const desktopInput = setupPage.getByLabel('Send a note, link, or file');
          await desktopInput.fill('https://github.com/vercel/next.js/releases/tag/v16.4.0');
          await desktopInput.press('Enter');
          await setupPage.getByText('https://github.com/vercel/next.js/releases/tag/v16.4.0').first().waitFor({
            state: 'visible',
            timeout: 10_000,
          });
          await uploadFromPage(phonePage, {
            name: 'Studio_Shot.HEIC',
            mimeType: 'image/heic',
            buffer: heicBuffer,
          });
          await setupPage.getByText('Studio_Shot.HEIC', { exact: true }).first().waitFor({
            state: 'visible',
            timeout: 15_000,
          });
        },
      });
      const { phonePage, recordPage } = session;

      const qrCardBox = await measureBox(
        recordPage.locator('[class*="mobileQrStagePanel"], [aria-label="Devices"]').first(),
        10,
        1280,
        720
      );
      // Beat 1: Desktop shows QR code in rail while Phone is ready (~2.4s)
      await recordPage.waitForTimeout(2400);

      // Beat 2: Phone drops IMG_4092.MOV across to Desktop
      const uploadStartFrame = session.relFrame();
      await uploadFromPage(phonePage, {
        name: 'IMG_4092.MOV',
        mimeType: 'video/quicktime',
        buffer: movBuffer,
      });
      await recordPage.evaluate(() => window.dispatchEvent(new Event('focus')));

      const clipBubble = recordPage
        .locator('[class*="msgRow"]')
        .filter({ hasText: 'IMG_4092.MOV' })
        .last();
      await clipBubble.waitFor({ state: 'visible', timeout: 20_000 });
      const arrivedFrame = session.relFrame();

      // Close QR panel cleanly once file arrives so full feed + file bubble breathe
      const hideQrBtn = recordPage.locator('button[aria-label*="Hide QR code"]').first();
      if (await hideQrBtn.isVisible().catch(() => false)) {
        await hideQrBtn.click();
        await recordPage.waitForTimeout(350);
      }

      const movBubbleBox = await measureBox(
        clipBubble.locator('[class*="bubbleIn"], [class*="bubbleOut"]').first(),
        10,
        1280,
        720
      );
      await recordPage.waitForTimeout(650);

      // Beat 3a: Click Preview IMG_4092.MOV -> play real video smoothly at full res
      const previewBtn = recordPage.getByRole('button', { name: 'Preview IMG_4092.MOV' }).last();
      await smoothClick(recordPage, previewBtn);

      const previewVideo = recordPage.locator('video').last();
      await previewVideo.waitFor({ state: 'visible', timeout: 15_000 });
      await recordPage.waitForFunction(
        () => {
          const vids = document.querySelectorAll('video');
          const v = vids[vids.length - 1];
          return Boolean(v && v.readyState >= 2);
        },
        undefined,
        { timeout: 15_000 }
      );
      const previewOpenFrame = session.relFrame();
      await recordPage.evaluate(() => {
        const vids = document.querySelectorAll('video');
        const v = vids[vids.length - 1];
        if (v) {
          v.muted = true;
          v.loop = true;
          return v.play().catch(() => {});
        }
      });
      await recordPage.waitForTimeout(2300);

      // Beat 3b: Close preview modal -> Share -> Create & copy encrypted Drop Link
      await recordPage.keyboard.press('Escape');
      await previewVideo.waitFor({ state: 'detached', timeout: 10_000 });
      await recordPage.waitForTimeout(300);

      await smoothHover(recordPage, clipBubble);
      await recordPage.waitForTimeout(160);
      const shareBtn = clipBubble.locator('[class*="bubbleCluster"] button[aria-label="Share"]');
      await smoothClick(recordPage, shareBtn);

      const createLinkBtn = recordPage.getByRole('button', { name: /Create & copy link/i });
      await createLinkBtn.waitFor({ state: 'visible', timeout: 10_000 });
      await recordPage.waitForTimeout(280);
      await smoothClick(recordPage, createLinkBtn);

      await recordPage.getByLabel('Shareable encrypted link').waitFor({
        state: 'visible',
        timeout: 10_000,
      });
      const dropLinkFrame = session.relFrame();
      const shareDialogBox = await measureBox(recordPage.getByRole('dialog').first(), 10, 1280, 720);
      await recordPage.waitForTimeout(1300);

      const meta = await session.finalize(previewOpenFrame + 30, {
        events: {
          uploadStartFrame,
          arrivedFrame,
          previewOpenFrame,
          dropLinkFrame,
        },
        boxes: {
          qrCard: qrCardBox,
          movBubble: movBubbleBox,
          shareDialog: shareDialogBox,
        },
      });
      manifest.overview = meta;
      console.log('  overview captured:', meta);
    }

    // 2. HEIC -> JPG: Real Studio_Shot.HEIC in feed -> open ⋯ menu -> click Save as JPG -> local conversion completes
    if (!ONLY_SLUG || ONLY_SLUG === 'heic-to-jpg') {
      console.log('Recording Scenario 2: heic-to-jpg...');
      const session = await preparePairedSession(browser, 'heic-to-jpg', {
        seedFn: async ({ phonePage }) => {
          await uploadFromPage(phonePage, {
            name: 'IMG_4092.MOV',
            mimeType: 'video/quicktime',
            buffer: movBuffer,
          });
          await uploadFromPage(phonePage, {
            name: 'Studio_Shot.HEIC',
            mimeType: 'image/heic',
            buffer: heicBuffer,
          });
        },
      });
      const { recordPage } = session;

      const heicRow = recordPage
        .locator('[class*="msgRow"]')
        .filter({ hasText: 'Studio_Shot.HEIC' })
        .last();
      await heicRow.waitFor({ state: 'visible', timeout: 15_000 });
      const heicBubbleBox = await measureBox(
        heicRow.locator('[class*="bubbleIn"], [class*="bubbleOut"]').first(),
        10
      );
      await recordPage.waitForTimeout(550);

      await smoothHover(recordPage, heicRow);
      await recordPage.waitForTimeout(200);

      const moreBtn = heicRow.locator('[class*="bubbleCluster"] button[aria-label="Message actions"]');
      await smoothClick(recordPage, moreBtn);

      const saveAsJpgItem = recordPage.getByRole('menuitem', { name: /Save as JPG/i });
      await saveAsJpgItem.waitFor({ state: 'visible', timeout: 10_000 });
      const menuOpenedFrame = session.relFrame();
      const dropdownMenuBox = await measureBox(recordPage.getByRole('menu').first(), 10);
      await recordPage.waitForTimeout(500);

      const downloadPromise = recordPage.waitForEvent('download', { timeout: 25_000 });
      await smoothHover(recordPage, saveAsJpgItem);
      await recordPage.waitForTimeout(350);
      const jpgClickedFrame = session.relFrame();
      await pageMouseClickCurrent(recordPage);
      const download = await downloadPromise;
      const convertedFrame = session.relFrame();
      console.log('  HEIC converted locally to:', download.suggestedFilename());
      await recordPage.waitForTimeout(1600);

      const meta = await session.finalize(convertedFrame + 16, {
        events: { menuOpenedFrame, jpgClickedFrame, convertedFrame },
        boxes: { heicBubble: heicBubbleBox, dropdownMenu: dropdownMenuBox },
      });
      manifest['heic-to-jpg'] = meta;
      console.log('  heic-to-jpg captured:', meta);
    }

    // 3. Folder sync: Connect mock "Lyga" PC folder -> turn on Auto-save -> Phone drops IMG_4092.MOV -> auto-saves to disk
    if (!ONLY_SLUG || ONLY_SLUG === 'folder-sync') {
      console.log('Recording Scenario 3: folder-sync...');
      const session = await preparePairedSession(browser, 'folder-sync', {
        mockFolder: true,
        seedFn: async ({ phonePage }) => {
          await uploadFromPage(phonePage, {
            name: 'Studio_Shot.HEIC',
            mimeType: 'image/heic',
            buffer: heicBuffer,
          });
        },
      });
      const { phonePage, recordPage } = session;

      await recordPage.getByText('Studio_Shot.HEIC').waitFor({ state: 'visible', timeout: 15_000 });
      await recordPage.waitForTimeout(550);

      const chooseFolderBtn = recordPage.getByRole('button', { name: /Auto-save to PC/i });
      await smoothClick(recordPage, chooseFolderBtn);
      await recordPage.getByText('Lyga', { exact: true }).waitFor({ state: 'visible', timeout: 10_000 });
      const folderConnectedFrame = session.relFrame();
      const folderCardBox = await measureBox(
        recordPage.locator('[aria-label="Auto-save to PC"]').first(),
        10
      );
      await recordPage.waitForTimeout(350);

      const autoSaveSwitch = recordPage.getByRole('switch', { name: /Auto-save/i });
      await smoothClick(recordPage, autoSaveSwitch);
      await recordPage.waitForFunction(() => {
        const el = document.querySelector('[role="switch"][aria-label="Auto-save"]');
        return el?.getAttribute('aria-checked') === 'true';
      });
      const autoSaveOnFrame = session.relFrame();
      await recordPage.waitForTimeout(450);

      await uploadFromPage(phonePage, {
        name: 'IMG_4092.MOV',
        mimeType: 'video/quicktime',
        buffer: movBuffer,
      });
      await recordPage.evaluate(() => window.dispatchEvent(new Event('focus')));
      const incomingClipRow = recordPage
        .locator('[class*="msgRow"]')
        .filter({ hasText: 'IMG_4092.MOV' })
        .last();
      await incomingClipRow.waitFor({ state: 'visible', timeout: 15_000 });

      await recordPage.waitForFunction(
        () => Object.keys(window.__lygaMockFolderFiles || {}).some((k) => k.includes('IMG_4092')),
        undefined,
        { timeout: 15_000 }
      );
      const clipSavedFrame = session.relFrame();
      const clipBubbleBox = await measureBox(
        incomingClipRow.locator('[class*="bubbleIn"], [class*="bubbleOut"]').first(),
        10
      );
      await recordPage.waitForTimeout(1650);

      const meta = await session.finalize(clipSavedFrame + 16, {
        events: { folderConnectedFrame, autoSaveOnFrame, clipSavedFrame },
        boxes: { folderCard: folderCardBox, clipBubble: clipBubbleBox },
      });
      manifest['folder-sync'] = meta;
      console.log('  folder-sync captured:', meta);
    }

    // 4. Shared links: Hover Q3_Pitch_Deck.pdf -> click Share -> Create & copy link -> Close modal -> Copy from Shared links rail
    if (!ONLY_SLUG || ONLY_SLUG === 'shared-links') {
      console.log('Recording Scenario 4: shared-links...');
      const session = await preparePairedSession(browser, 'shared-links', {
        seedFn: async ({ phonePage, setupPage }) => {
          await uploadFromPage(phonePage, {
            name: 'Studio_Shot.HEIC',
            mimeType: 'image/heic',
            buffer: heicBuffer,
          });
          await uploadFromPage(setupPage, {
            name: 'Q3_Pitch_Deck.pdf',
            mimeType: 'application/pdf',
            buffer: pdfBuffer,
          });
        },
      });
      const { recordPage } = session;

      const pdfRow = recordPage
        .locator('[class*="msgRow"]')
        .filter({ hasText: 'Q3_Pitch_Deck.pdf' })
        .last();
      await pdfRow.waitFor({ state: 'visible', timeout: 15_000 });
      const pdfBubbleBox = await measureBox(
        pdfRow.locator('[class*="bubbleIn"], [class*="bubbleOut"]').first(),
        10
      );
      await recordPage.waitForTimeout(550);

      await smoothHover(recordPage, pdfRow);
      await recordPage.waitForTimeout(200);

      const shareBtn = pdfRow.locator('[class*="bubbleCluster"] button[aria-label="Share"]');
      await smoothClick(recordPage, shareBtn);

      const createLinkBtn = recordPage.getByRole('button', { name: /Create & copy link/i });
      await createLinkBtn.waitFor({ state: 'visible', timeout: 10_000 });
      const modalOpenedFrame = session.relFrame();
      const shareDialogBox = await measureBox(recordPage.getByRole('dialog').first(), 10);
      await recordPage.waitForTimeout(400);
      await smoothClick(recordPage, createLinkBtn);

      await recordPage.getByLabel('Shareable encrypted link').waitFor({
        state: 'visible',
        timeout: 10_000,
      });
      const linkCreatedFrame = session.relFrame();
      await recordPage.waitForTimeout(1100);

      const closeModalBtn = recordPage.getByRole('button', { name: 'Close modal', exact: true });
      await smoothClick(recordPage, closeModalBtn);
      const modalClosedFrame = session.relFrame();
      await recordPage.waitForTimeout(400);

      const copyRailBtn = recordPage.getByRole('button', { name: /Copy link for Q3_Pitch_Deck/i });
      const railLinksBox = await measureBox(
        recordPage.locator('section:has-text("Shared links"), div:has-text("Shared links")').last(),
        8
      );
      await smoothClick(recordPage, copyRailBtn);
      const railCopyFrame = session.relFrame();
      await recordPage.waitForTimeout(1450);

      const meta = await session.finalize(linkCreatedFrame + 16, {
        events: { modalOpenedFrame, linkCreatedFrame, modalClosedFrame, railCopyFrame },
        boxes: { pdfBubble: pdfBubbleBox, shareDialog: shareDialogBox, railLinks: railLinksBox },
      });
      manifest['shared-links'] = meta;
      console.log('  shared-links captured:', meta);
    }

    await fs.writeFile(
      path.join(CAPTURES_DIR, 'manifest.json'),
      JSON.stringify(manifest, null, 2),
      'utf8'
    );
    console.log('Wrote manifest.json successfully.');
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    killProcessTree(serverProc.pid);
    await new Promise((r) => setTimeout(r, 400));
    if (fsSync.existsSync(captureDistDir)) {
      await fs.rm(captureDistDir, { recursive: true, force: true }).catch(() => {});
    }
    if (fsSync.existsSync(TMP_DIR)) {
      await fs.rm(TMP_DIR, { recursive: true, force: true }).catch(() => {});
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
