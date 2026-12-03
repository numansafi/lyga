import jsQR from 'jsqr';

interface QrDecodeRequest {
  id: number;
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

interface QrDecodeResponse {
  id: number;
  rawValue: string | null;
}

self.addEventListener('message', (event: MessageEvent<QrDecodeRequest>) => {
  const { id, data, width, height } = event.data;
  try {
    const decoded = jsQR(data, width, height);
    const reply: QrDecodeResponse = { id, rawValue: decoded?.data ?? null };
    self.postMessage(reply);
  } catch {
    const reply: QrDecodeResponse = { id, rawValue: null };
    self.postMessage(reply);
  }
});
