import { crc32 } from './crc32.ts';

interface CrcWorkerRequest {
  id: number;
  chunks: Uint8Array[];
}

interface CrcWorkerResponse {
  id: number;
  crcs?: number[];
  error?: string;
}

self.addEventListener('message', (event: MessageEvent<CrcWorkerRequest>) => {
  const { id, chunks } = event.data;
  try {
    const crcs = chunks.map((chunk) => crc32(chunk));
    const reply: CrcWorkerResponse = { id, crcs };
    self.postMessage(reply);
  } catch (err) {
    const reply: CrcWorkerResponse = {
      id,
      error: err instanceof Error ? err.message : 'CRC computation failed.',
    };
    self.postMessage(reply);
  }
});
