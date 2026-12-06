'use client';

import { useEffect, useRef, useState } from 'react';
import { Modal } from '@mantine/core';
import { Camera } from 'lucide-react';
import { parseAllowedPairQrUrl } from '@/lib/mvp/qr-scan-url';
import styles from './Login.module.css';

interface MobileQrScannerModalProps {
  opened: boolean;
  onClose: () => void;
  onDetected: (relativePairUrl: string) => void;
}

interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue?: string }>>;
}

type JsQrFn = typeof import('jsqr').default;

export function MobileQrScannerModal({
  opened,
  onClose,
  onDetected,
}: MobileQrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanHint, setScanHint] = useState(
    'Open Lyga on your signed-in computer → Devices → Add, then scan its QR code.'
  );

  useEffect(() => {
    if (!opened) return;
    let active = true;
    let timerId: number | null = null;
    let detector: BarcodeDetectorLike | null = null;
    let jsQrDecode: JsQrFn | null = null;

    const stopStream = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }
    };

    const handleRawValue = (raw: string): boolean => {
      const pairPath = parseAllowedPairQrUrl(raw, window.location.origin);
      if (!pairPath) {
        setScanHint(
          'Not a Lyga pairing QR code. Open Devices → Add on your signed-in computer and scan that code.'
        );
        return false;
      }
      stopStream();
      onDetectedRef.current(pairPath);
      return true;
    };

    const scanFrame = async () => {
      if (!active) return;
      const video = videoRef.current;
      if (video && video.readyState >= 2 && video.videoWidth > 0) {
        try {
          if (detector) {
            try {
              const codes = await detector.detect(video);
              for (const item of codes) {
                if (item.rawValue && handleRawValue(item.rawValue)) return;
              }
            } catch {
              detector = null;
              if (!jsQrDecode) {
                const mod = await import('jsqr');
                jsQrDecode = mod.default;
              }
            }
          }
          if (!detector && jsQrDecode) {
            const canvas = canvasRef.current;
            if (canvas) {
              const w = Math.min(video.videoWidth, 720);
              const h = Math.round((video.videoHeight / video.videoWidth) * w);
              if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w;
                canvas.height = h;
              }
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(video, 0, 0, w, h);
                const imgData = ctx.getImageData(0, 0, w, h);
                const decoded = jsQrDecode(imgData.data, w, h, { inversionAttempts: 'dontInvert' });
                if (decoded?.data && handleRawValue(decoded.data)) return;
              }
            }
          }
        } catch {
          // ignore transient frame decode error
        }
      }
      if (active) {
        timerId = window.setTimeout(() => void scanFrame(), 220);
      }
    };

    async function startCamera() {
      setCameraError(null);
      setScanHint(
        'Open Lyga on your signed-in computer → Devices → Add, then scan its QR code.'
      );
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Live camera preview is unavailable here. Use Take QR photo below.');
        return;
      }
      try {
        const BD = (
          window as unknown as {
            BarcodeDetector?: new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
          }
        ).BarcodeDetector;
        if (BD) {
          try {
            detector = new BD({ formats: ['qr_code'] });
          } catch {
            detector = null;
          }
        }
        if (!detector) {
          const mod = await import('jsqr');
          jsQrDecode = mod.default;
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (!active) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        void scanFrame();
      } catch {
        if (!active) return;
        setCameraError('Camera access was blocked. Tap Take QR photo below instead.');
      }
    }

    void startCamera();

    return () => {
      active = false;
      stopStream();
    };
  }, [opened]);

  const handlePhotoFile = async (file: File | undefined) => {
    if (!file) return;
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(file);
      const canvas = canvasRef.current ?? document.createElement('canvas');
      const w = Math.min(bitmap.width, 1024);
      const h = Math.round((bitmap.height / bitmap.width) * w);
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(bitmap, 0, 0, w, h);
      bitmap.close();
      bitmap = null;
      const imgData = ctx.getImageData(0, 0, w, h);
      let rawDecoded: string | null = null;
      if (typeof Worker !== 'undefined') {
        rawDecoded = await new Promise<string | null>((resolve) => {
          let worker: Worker | null = null;
          let settled = false;
          const finish = (val: string | null) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            worker?.terminate();
            resolve(val);
          };
          const timer = window.setTimeout(() => finish(null), 8000);
          try {
            worker = new Worker(new URL('@/lib/mvp/qr-decode.worker.ts', import.meta.url));
            worker.onmessage = (event: MessageEvent<{ id: number; rawValue: string | null }>) => {
              if (event.data?.id === 1) finish(event.data.rawValue ?? null);
            };
            worker.onerror = () => finish(null);
            worker.postMessage({ id: 1, data: imgData.data, width: w, height: h });
          } catch {
            finish(null);
          }
        });
      }
      if (!rawDecoded) {
        const mod = await import('jsqr');
        rawDecoded = mod.default(imgData.data, w, h)?.data ?? null;
      }
      if (rawDecoded) {
        const pairPath = parseAllowedPairQrUrl(rawDecoded, window.location.origin);
        if (pairPath) {
          onDetected(pairPath);
          return;
        }
      }
      setScanHint('Could not find a valid Lyga pairing QR code in that photo.');
    } catch {
      setScanHint('Could not read that photo. Try again.');
    } finally {
      bitmap?.close();
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Scan QR from your computer"
      centered
      size="sm"
      closeButtonProps={{ 'aria-label': 'Close scanner' }}
      classNames={{
        content: styles.scannerModalContent,
        header: styles.scannerModalHeader,
        title: styles.scannerModalTitle,
        close: styles.scannerModalClose,
        body: styles.scannerModalBody,
      }}
    >
      <div className={styles.scannerStack}>
        {cameraError ? (
          <div className={styles.scannerErrorBox} role="alert">
            {cameraError}
          </div>
        ) : (
          <div className={styles.scannerViewport}>
            <video ref={videoRef} playsInline muted className={styles.scannerVideo} />
            <div className={styles.scannerReticle} aria-hidden="true" />
          </div>
        )}
        <canvas ref={canvasRef} hidden />
        <p className={styles.scannerHint} role="status">
          {scanHint}
        </p>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            void handlePhotoFile(file);
          }}
        />
        <button
          type="button"
          className={styles.scannerPhotoBtn}
          onClick={() => fileInputRef.current?.click()}
        >
          <Camera size={15} aria-hidden="true" />
          <span>Take QR photo</span>
        </button>
      </div>
    </Modal>
  );
}
