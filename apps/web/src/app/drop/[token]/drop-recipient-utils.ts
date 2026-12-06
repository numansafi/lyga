'use client';

export type GoneReason = 'expired' | 'revoked' | 'limit_reached';

export class DropGoneError extends Error {
  reason?: GoneReason;
  constructor(message: string, reason?: GoneReason) {
    super(message);
    this.reason = reason;
  }
}

export async function resolveDropDownloadUrl(
  token: string,
  options: {
    refresh?: boolean;
    purpose?: 'preview' | 'download';
    itemIndex?: number;
    grant?: string;
  } = {}
): Promise<{
  downloadUrl: string;
  mode: 'r2' | 'local';
  grant?: string;
  downloadCount?: number;
  maxDownloads?: number | null;
}> {
  const sp = new URLSearchParams();
  if (options.refresh) sp.set('refresh', '1');
  if (options.purpose) sp.set('purpose', options.purpose);
  if (options.itemIndex !== undefined) sp.set('itemIndex', String(options.itemIndex));
  if (options.grant) sp.set('grant', options.grant);
  const qs = sp.toString();

  const res = await fetch(
    `/api/drop/${encodeURIComponent(token)}/download-url${qs ? `?${qs}` : ''}`,
    { cache: 'no-store' }
  );
  if (res.status === 410) {
    const err = (await res.json().catch(() => null)) as { reason?: GoneReason; error?: string } | null;
    throw new DropGoneError(
      err?.error || 'This link has expired or been revoked.',
      err?.reason
    );
  }
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error || 'Unable to prepare download.');
  }
  const data = (await res.json()) as {
    downloadUrl?: string;
    mode?: 'r2' | 'local';
    grant?: string;
    downloadCount?: number;
    maxDownloads?: number | null;
  };
  if (!data.downloadUrl) {
    throw new Error('Unable to prepare download.');
  }
  return {
    downloadUrl: data.downloadUrl,
    mode: data.mode ?? 'r2',
    grant: data.grant,
    downloadCount: data.downloadCount,
    maxDownloads: data.maxDownloads,
  };
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
