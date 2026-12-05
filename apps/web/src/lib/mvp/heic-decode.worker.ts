interface HeicDecodeWorkerRequest {
  id: number;
  buffer: ArrayBuffer;
  mimeType: string;
  quality: number;
}

interface HeicDecodeWorkerResponse {
  id: number;
  ok: boolean;
  buffer?: ArrayBuffer;
  error?: string;
}

type HeicToFn = typeof import('heic-to/csp')['heicTo'];
let cachedHeicTo: HeicToFn | null = null;

async function getHeicTo(): Promise<HeicToFn> {
  if (!cachedHeicTo) {
    const mod = await import('heic-to/csp');
    cachedHeicTo = mod.heicTo;
  }
  return cachedHeicTo;
}

function postReply(reply: HeicDecodeWorkerResponse, transfer?: Transferable[]): void {
  const scope = self as unknown as {
    postMessage: (message: unknown, transfer?: Transferable[]) => void;
  };
  if (transfer && transfer.length > 0) {
    scope.postMessage(reply, transfer);
  } else {
    scope.postMessage(reply);
  }
}

self.addEventListener('message', (event: MessageEvent<HeicDecodeWorkerRequest>) => {
  const { id, buffer, mimeType, quality } = event.data;
  void (async () => {
    try {
      const heicTo = await getHeicTo();
      const inputBlob = new Blob([buffer], { type: mimeType || 'image/heic' });
      const result = await heicTo({
        blob: inputBlob,
        type: 'image/jpeg',
        quality,
      });
      if (!(result instanceof Blob) || result.size === 0) {
        postReply({ id, ok: false, error: 'HEIC conversion produced an empty file.' });
        return;
      }
      const outBuf = await result.arrayBuffer();
      postReply({ id, ok: true, buffer: outBuf }, [outBuf]);
    } catch (err) {
      postReply({
        id,
        ok: false,
        error: err instanceof Error ? err.message : 'HEIC conversion failed.',
      });
    }
  })();
});
