import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, '..');
const PUBLIC_DEMO_DIR = path.join(WEB_DIR, 'public', 'demo');
const BASE_URL = process.env.DEMO_BASE_URL || 'http://localhost:3000';

function findFfmpeg() {
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const msPlaywright = path.join(localAppData, 'ms-playwright');
    if (fs.existsSync(msPlaywright)) {
      for (const entry of fs.readdirSync(msPlaywright)) {
        if (entry.startsWith('ffmpeg-')) {
          const candidate = path.join(msPlaywright, entry, 'ffmpeg-win64.exe');
          if (fs.existsSync(candidate)) return candidate;
        }
      }
    }
  }
  return 'ffmpeg';
}

async function main() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lyga-demo-rec-'));
  const videoDir = path.join(tmpRoot, 'videos');
  fs.mkdirSync(videoDir, { recursive: true });
  fs.mkdirSync(PUBLIC_DEMO_DIR, { recursive: true });

  const sampleImagePath = path.join(tmpRoot, 'IMG_4092.png');
  fs.copyFileSync(path.join(WEB_DIR, 'public', 'og-image.png'), sampleImagePath);

  console.log('Recording against:', BASE_URL);
  const browser = await chromium.launch({ headless: true });

  try {
    const email = `demo-${Date.now()}@lyga.app`;

    // 1. Desktop Browser Context (1120x700)
    const desktopCtx = await browser.newContext({
      viewport: { width: 1120, height: 700 },
      recordVideo: { dir: videoDir, size: { width: 1120, height: 700 } },
    });
    const desktopPage = await desktopCtx.newPage();
    await desktopPage.goto(`${BASE_URL}/login`);
    const authDesktop = await desktopPage.request.post(`${BASE_URL}/api/auth/session`, {
      data: { devEmail: email },
    });
    if (!authDesktop.ok()) {
      throw new Error(`Desktop auth failed: ${authDesktop.status()} ${await authDesktop.text()}`);
    }
    await desktopPage.goto(`${BASE_URL}/app`);
    await desktopPage.getByLabel('Send a note, link, or file').waitFor({ state: 'visible', timeout: 30_000 });

    // 2. Phone Context (390x700)
    const phoneCtx = await browser.newContext({
      viewport: { width: 390, height: 700 },
      hasTouch: true,
      isMobile: true,
      recordVideo: { dir: videoDir, size: { width: 390, height: 700 } },
    });
    const phonePage = await phoneCtx.newPage();
    await phonePage.goto(`${BASE_URL}/login`);
    const authPhone = await phonePage.request.post(`${BASE_URL}/api/auth/session`, {
      data: { devEmail: email },
    });
    if (!authPhone.ok()) {
      throw new Error(`Phone auth failed: ${authPhone.status()} ${await authPhone.text()}`);
    }
    await phonePage.goto(`${BASE_URL}/app`);
    await phonePage.getByLabel('Send a note, link, or file').waitFor({ state: 'visible', timeout: 30_000 });

    // Pause briefly on clean connected state
    await desktopPage.waitForTimeout(1400);

    // Phone uploads a real image via the composer file input
    console.log('Phone uploading image...');
    const fileInput = phonePage.locator('input[type="file"]').first();
    await fileInput.setInputFiles(sampleImagePath);
    await phonePage.waitForTimeout(900);
    const phoneSendBtn = phonePage.getByRole('button', { name: 'Send message' });
    if (await phoneSendBtn.isEnabled()) {
      await phoneSendBtn.click();
    }
    await phonePage.waitForTimeout(1500);

    // Phone sends a note
    console.log('Phone sending note...');
    const phoneComposer = phonePage.getByLabel('Send a note, link, or file');
    await phoneComposer.fill('Sent straight from iPhone — full resolution, zero compression.');
    await phonePage.waitForTimeout(500);
    await phoneSendBtn.click();

    // Wait for desktop polling/sync to display the items
    await desktopPage.waitForTimeout(3000);
    const hasNote = await desktopPage
      .getByText('Sent straight from iPhone')
      .isVisible()
      .catch(() => false);
    if (!hasNote) {
      await desktopPage.reload({ waitUntil: 'networkidle' });
    }
    await desktopPage.waitForTimeout(1800);

    // Desktop clicks Media tab briefly, then back to All
    const mediaTab = desktopPage.getByRole('tab', { name: /Media/i }).first();
    if (await mediaTab.isVisible().catch(() => false)) {
      await mediaTab.click();
      await desktopPage.waitForTimeout(1400);
      const allTab = desktopPage.getByRole('tab', { name: /All/i }).first();
      if (await allTab.isVisible().catch(() => false)) {
        await allTab.click();
      }
    }
    await desktopPage.waitForTimeout(1500);

    const desktopVideoPath = await desktopPage.video()?.path();
    const phoneVideoPath = await phonePage.video()?.path();

    await phoneCtx.close();
    await desktopCtx.close();

    if (!desktopVideoPath || !phoneVideoPath) {
      throw new Error('Failed to capture both desktop and phone videos.');
    }

    const ffmpeg = findFfmpeg();
    console.log('Compositing videos with FFmpeg:', ffmpeg);

    const outWebm = path.join(PUBLIC_DEMO_DIR, 'lyga-demo.webm');
    const outMp4 = path.join(PUBLIC_DEMO_DIR, 'lyga-demo.mp4');
    const outPoster = path.join(PUBLIC_DEMO_DIR, 'lyga-demo-poster.webp');

    const filterComplex = [
      'color=c=#072b28:s=1220x580[bg]',
      '[0:v]scale=300:538[phone]',
      '[1:v]scale=860:538[desktop]',
      '[bg][phone]overlay=20:21:shortest=1[with_phone]',
      '[with_phone][desktop]overlay=340:21:shortest=1[out]',
    ].join(';');

    const mp4Res = spawnSync(
      ffmpeg,
      [
        '-y',
        '-i',
        phoneVideoPath,
        '-i',
        desktopVideoPath,
        '-filter_complex',
        filterComplex,
        '-map',
        '[out]',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        '22',
        '-preset',
        'medium',
        '-movflags',
        '+faststart',
        outMp4,
      ],
      { stdio: 'inherit' }
    );
    if (mp4Res.status !== 0) throw new Error('FFmpeg MP4 composite failed');

    const webmRes = spawnSync(
      ffmpeg,
      ['-y', '-i', outMp4, '-c:v', 'libvpx-vp9', '-crf', '30', '-b:v', '0', outWebm],
      { stdio: 'inherit' }
    );
    if (webmRes.status !== 0) throw new Error('FFmpeg WebM encode failed');

    const posterRes = spawnSync(
      ffmpeg,
      ['-y', '-sseof', '-1.5', '-i', outMp4, '-vframes', '1', outPoster],
      { stdio: 'inherit' }
    );
    if (posterRes.status !== 0) throw new Error('FFmpeg poster extraction failed');

    console.log('Done! Demo assets written to:', PUBLIC_DEMO_DIR);
  } finally {
    await browser.close().catch(() => {});
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
