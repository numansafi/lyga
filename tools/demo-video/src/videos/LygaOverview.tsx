import React from 'react';
import { Easing, interpolate, useCurrentFrame } from 'remotion';
import manifest from '../../public/captures/manifest.json';
import {
  DUAL_DESKTOP_CHROME_H,
  DUAL_DESKTOP_H,
  DUAL_DESKTOP_LEFT,
  DUAL_DESKTOP_TOP,
  DUAL_DESKTOP_W,
  DUAL_PHONE_LEFT,
  DUAL_PHONE_OUTER_W,
  DUAL_PHONE_TOP,
  DualDeviceStage,
} from '../shared/LygaStage';
import { QrScanLine, SpotlightOverlay } from '../shared/MotionCallouts';

export const HERO_TOTAL_FRAMES = 450; // 15s @ 30fps
export const HERO_LIVE_FRAMES = 360; // 0-12s live dual-device action, 12-15s looping end frame

function desktopBoxCenter(box: { x: number; y: number; width: number; height: number }) {
  return {
    x: DUAL_DESKTOP_LEFT + (box.x + box.width / 2) * DUAL_DESKTOP_W,
    y: DUAL_DESKTOP_TOP + DUAL_DESKTOP_CHROME_H + (box.y + box.height / 2) * DUAL_DESKTOP_H,
  };
}

function computeDualCameraToPoint(canvasX: number, canvasY: number, scale: number) {
  const TARGET_X = 960;
  const TARGET_Y = 540;
  const maxTx = Math.max(0, 960 * (scale - 1));
  const maxTy = Math.max(0, 540 * (scale - 1));
  const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  return {
    scale,
    x: clamp(TARGET_X - 960 - (canvasX - 960) * scale, maxTx),
    y: clamp(TARGET_Y - 540 - (canvasY - 540) * scale, maxTy),
  };
}

export const LygaOverview: React.FC = () => {
  const frame = useCurrentFrame();
  const entry = manifest.overview;
  const {
    uploadStartFrame,
    arrivedFrame,
    previewOpenFrame,
    dropLinkFrame,
  } = entry.events;
  const { qrCard, movBubble, shareDialog } = entry.boxes;

  // Map full live capture smoothly onto frames 0..360 (0-12s)
  const playbackRate = Math.max(
    0.75,
    Math.min(2.4, entry.durationInFrames / HERO_LIVE_FRAMES)
  );
  const toComp = (capFrame: number) => Math.round(capFrame / playbackRate);

  const fUpload = Math.max(36, toComp(uploadStartFrame));
  const fArrived = Math.max(fUpload + 28, toComp(arrivedFrame));
  const fPreview = Math.max(fArrived + 28, toComp(previewOpenFrame));
  const fDropLink = Math.max(fPreview + 36, Math.min(344, toComp(dropLinkFrame)));

  // True Screen-Studio macro camera poses for each storyboard beat
  const camWide = { scale: 1, x: 0, y: 0 };
  const qrPt = desktopBoxCenter(qrCard);
  const camQr = computeDualCameraToPoint(qrPt.x - 18, qrPt.y + 8, 2.35);
  const camPhoneDrop = computeDualCameraToPoint(
    DUAL_PHONE_LEFT + DUAL_PHONE_OUTER_W / 2 + 24,
    DUAL_PHONE_TOP + 520,
    1.95
  );
  const movPt = desktopBoxCenter(movBubble);
  const camMovArrived = computeDualCameraToPoint(movPt.x + 28, movPt.y + 10, 2.25);
  const camPlayback = computeDualCameraToPoint(
    DUAL_DESKTOP_LEFT + DUAL_DESKTOP_W * 0.5,
    DUAL_DESKTOP_TOP + DUAL_DESKTOP_CHROME_H + DUAL_DESKTOP_H * 0.5,
    1.72
  );
  const sharePt = desktopBoxCenter(shareDialog);
  const camDropLink = computeDualCameraToPoint(sharePt.x + 12, sharePt.y, 2.35);

  // Strictly monotonic camera keyframes
  const k1 = 10;
  const k2 = Math.max(k1 + 10, 22);
  const k3 = Math.max(k2 + 6, fUpload - 6);
  const k4 = Math.max(k3 + 10, fUpload + 10);
  const k5 = Math.max(k4 + 8, fArrived - 6);
  const k6 = Math.max(k5 + 10, fArrived + 6);
  const k7 = Math.max(k6 + 8, fPreview - 12);
  const k8 = Math.max(k7 + 10, fPreview + 4);
  const k9 = Math.max(k8 + 8, fDropLink - 22);
  const k10 = Math.max(k9 + 10, fDropLink - 4);
  const k11 = 352;
  const k12 = 368;

  const camFrames = [0, k1, k2, k3, k4, k5, k6, k7, k8, k9, k10, k11, k12];
  const camOptions = {
    extrapolateLeft: 'clamp' as const,
    extrapolateRight: 'clamp' as const,
    easing: Easing.inOut(Easing.cubic),
  };

  const camScale = interpolate(
    frame,
    camFrames,
    [
      camWide.scale,
      camWide.scale,
      camQr.scale,
      camQr.scale,
      camPhoneDrop.scale,
      camPhoneDrop.scale,
      camMovArrived.scale,
      camMovArrived.scale,
      camPlayback.scale,
      camPlayback.scale,
      camDropLink.scale,
      camDropLink.scale,
      camWide.scale,
    ],
    camOptions
  );
  const camX = interpolate(
    frame,
    camFrames,
    [
      camWide.x,
      camWide.x,
      camQr.x,
      camQr.x,
      camPhoneDrop.x,
      camPhoneDrop.x,
      camMovArrived.x,
      camMovArrived.x,
      camPlayback.x,
      camPlayback.x,
      camDropLink.x,
      camDropLink.x,
      camWide.x,
    ],
    camOptions
  );
  const camY = interpolate(
    frame,
    camFrames,
    [
      camWide.y,
      camWide.y,
      camQr.y,
      camQr.y,
      camPhoneDrop.y,
      camPhoneDrop.y,
      camMovArrived.y,
      camMovArrived.y,
      camPlayback.y,
      camPlayback.y,
      camDropLink.y,
      camDropLink.y,
      camWide.y,
    ],
    camOptions
  );

  // Animated encrypted bridge beam while Phone sends IMG_4092.MOV to Browser
  const beamEnvelope = interpolate(
    frame,
    [fUpload - 4, fUpload + 8, fArrived + 10, fArrived + 22],
    [0, 1, 1, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
  );
  const beamProgress =
    beamEnvelope > 0.01 ? ((frame - fUpload) / 28) * beamEnvelope : 0;

  // Beat 1 spotlight + laser scan line over QR code
  const qrSpot = interpolate(
    frame,
    [8, 18, fUpload - 6, fUpload + 4],
    [0, 1, 1, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
  );

  // Beat 2 spotlight: Arrived .MOV bubble in Desktop feed
  const movSpot = interpolate(
    frame,
    [fArrived - 2, fArrived + 8, fPreview - 12, fPreview - 2],
    [0, 1, 1, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
  );

  // Beat 3b spotlight: Encrypted Drop Link dialog
  const dropLinkSpot = interpolate(
    frame,
    [fDropLink - 4, fDropLink + 6, HERO_LIVE_FRAMES - 6, HERO_LIVE_FRAMES + 4],
    [0, 1, 1, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
  );

  // Beat 4 (12-15s): Clean dark mineral end frame + seamless loop veil
  const endFrameProgress = interpolate(frame, [356, 374], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const endFrameContentOpacity = interpolate(frame, [434, 447], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const introFadeOpacity = interpolate(frame, [0, 9], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <DualDeviceStage
      desktopVideoPath={entry.videoPath}
      phoneVideoPath={entry.phoneVideoPath}
      desktopStartFrame={entry.startFrame}
      phoneStartFrame={entry.phoneStartFrame}
      playbackRate={playbackRate}
      camScale={camScale}
      camX={camX}
      camY={camY}
      beamProgress={beamProgress}
      endFrameProgress={endFrameProgress}
      endFrameContentOpacity={endFrameContentOpacity}
      introFadeOpacity={introFadeOpacity}
      desktopOverlay={
        <>
          <SpotlightOverlay
            box={qrCard}
            progress={qrSpot}
            width={DUAL_DESKTOP_W}
            height={DUAL_DESKTOP_H}
            id="hero-qr-spot"
          />
          <QrScanLine
            box={qrCard}
            progress={qrSpot}
            width={DUAL_DESKTOP_W}
            height={DUAL_DESKTOP_H}
          />
          <SpotlightOverlay
            box={movBubble}
            progress={movSpot}
            width={DUAL_DESKTOP_W}
            height={DUAL_DESKTOP_H}
            id="hero-mov-spot"
          />
          <SpotlightOverlay
            box={shareDialog}
            progress={dropLinkSpot}
            width={DUAL_DESKTOP_W}
            height={DUAL_DESKTOP_H}
            id="hero-droplink-spot"
          />
        </>
      }
    />
  );
};
