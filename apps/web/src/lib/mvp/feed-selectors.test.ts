import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildCategoryGroups,
  computeVaultBreakdown,
  deduplicateZipPath,
  formatBytes,
  formatStorageBytes,
  getDateGroupLabel,
  getLinkPreviewInfo,
  getPreviewKind,
  getPreviewSizeLimit,
  isHeicFile,
  isHeicItem,
  isSafeExternalOpenMime,
  sanitizePreviewBlobMime,
  toJpegFileName,
  type DecryptedFeedItem,
} from './feed-selectors.ts';

function makeItem(overrides: Partial<DecryptedFeedItem['raw']> & { title?: string; body?: string | null; mimeType?: string }): DecryptedFeedItem {
  return {
    raw: {
      id: overrides.id ?? 'id-1',
      workspace_id: 'ws-1',
      kind: overrides.kind ?? 'text',
      encrypted_meta: 'm',
      encrypted_body: null,
      blob_key: overrides.blob_key ?? null,
      size_bytes: overrides.size_bytes ?? 0,
      chunk_count: 0,
      expires_at: overrides.expires_at ?? null,
      created_at: overrides.created_at ?? '2026-11-27T12:00:00.000Z',
    },
    meta: {
      title: overrides.title ?? 'Item',
      fileName: overrides.title ?? 'Item',
      mimeType: overrides.mimeType,
      senderDeviceId: 'dev-1',
    },
    bodyText: overrides.body ?? null,
  };
}

describe('mvp feed-selectors', () => {
  it('formats bytes and classifies preview kinds', () => {
    assert.equal(formatBytes(0), '0 B');
    assert.equal(formatBytes(512), '< 1 KB');
    assert.equal(formatBytes(2048), '2 KB');
    assert.equal(formatBytes(5 * 1024 * 1024), '5.0 MB');
    assert.equal(formatStorageBytes(0), '0 MB');
    assert.equal(formatStorageBytes(512), '< 0.1 MB');
    assert.equal(formatStorageBytes(1022 * 1024), '1.0 MB');
    assert.equal(formatStorageBytes(5 * 1024 * 1024), '5.0 MB');
    assert.equal(formatStorageBytes(100 * 1024 * 1024), '0.1 GB');
    assert.equal(formatStorageBytes(1.5 * 1024 ** 3), '1.50 GB');
    assert.equal(getPreviewKind(makeItem({ title: 'clip.MOV', kind: 'media' })), 'video');
    assert.equal(getPreviewKind(makeItem({ title: 'photo.heic', kind: 'media' })), 'image');
    assert.equal(getPreviewKind(makeItem({ title: 'voice-memo.m4a', kind: 'file' })), 'audio');
    assert.equal(getPreviewKind(makeItem({ title: 'track', kind: 'file', mimeType: 'audio/mpeg' })), 'audio');
    assert.equal(getPreviewSizeLimit('audio'), 100 * 1024 * 1024);
    assert.equal(getPreviewKind(makeItem({ title: 'spec.pdf', kind: 'file' })), 'pdf');
  });

  it('sanitizes preview blob MIME types and blocks active content from external open links', () => {
    assert.equal(sanitizePreviewBlobMime('text', 'text/html; charset=utf-8'), 'text/plain');
    assert.equal(sanitizePreviewBlobMime('pdf', 'text/html'), 'application/pdf');
    assert.equal(sanitizePreviewBlobMime('image', 'image/svg+xml'), 'application/octet-stream');
    assert.equal(sanitizePreviewBlobMime('image', 'image/png'), 'image/png');
    assert.equal(isSafeExternalOpenMime('text/html', 'index.html'), false);
    assert.equal(isSafeExternalOpenMime('image/svg+xml', 'icon.svg'), false);
    assert.equal(isSafeExternalOpenMime('application/xhtml+xml', 'doc.xhtml'), false);
    assert.equal(isSafeExternalOpenMime('text/xml', 'feed.xml'), false);
    assert.equal(isSafeExternalOpenMime('', 'payload.html'), false);
    assert.equal(isSafeExternalOpenMime('', 'vector.svg'), false);
    assert.equal(isSafeExternalOpenMime('application/pdf', 'spec.pdf'), true);
    assert.equal(isSafeExternalOpenMime('image/png', 'pic.png'), true);
  });

  it('extracts safe link previews and YouTube embed URLs', () => {
    assert.equal(getLinkPreviewInfo('javascript:alert(1)'), null);
    const yt = getLinkPreviewInfo('https://youtu.be/dQw4w9WgXcQ');
    assert.equal(yt?.hostname, 'youtu.be');
    assert.equal(yt?.youtubeEmbedUrl, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1');
  });

  it('groups category items with pinned first and computes vault breakdown', async () => {
    const today = new Date().toISOString();
    const a = makeItem({ id: 'a', kind: 'file', title: 'alpha.pdf', size_bytes: 1024, created_at: today });
    const b = makeItem({ id: 'b', kind: 'file', title: 'beta.zip', size_bytes: 4096, created_at: today });
    const c = makeItem({ id: 'c', kind: 'media', title: 'pic.png', size_bytes: 2048, created_at: today });

    const groups = buildCategoryGroups({
      filter: 'file',
      items: [a, b, c],
      searchQuery: '',
      sortBy: 'largest',
      deviceFilter: 'all',
      deviceId: 'dev-1',
      pinnedIds: ['a'],
    });
    assert.equal(groups[0]?.label, 'Pinned');
    assert.equal(groups[0]?.items[0]?.raw.id, 'a');
    assert.equal(groups[1]?.label, 'Largest first');
    assert.equal(groups[1]?.items[0]?.raw.id, 'b');

    const breakdown = computeVaultBreakdown([a, b, c]);
    assert.equal(breakdown.fileCount, 2);
    assert.equal(breakdown.fileBytes, 5120);
    assert.equal(breakdown.mediaCount, 1);
    assert.equal(breakdown.linkCount, 0);

    const linkItem = makeItem({
      id: 'link-1',
      kind: 'link',
      title: 'https://uselyga.com',
      size_bytes: 256,
      created_at: today,
    });
    const linkBreakdown = computeVaultBreakdown([a, linkItem]);
    assert.equal(linkBreakdown.linkCount, 1);
    assert.equal(linkBreakdown.linkBytes, 256);
    assert.equal(linkBreakdown.noteCount, 0);

    const { PLANS } = await import('../pricingplan.ts');
    const proBig = makeItem({
      id: 'pro-1',
      kind: 'media',
      title: '4k.mov',
      size_bytes: 10 * 1024 ** 3,
      created_at: today,
    });
    const proBreakdown = computeVaultBreakdown([proBig], PLANS.pro.maxStorageBytes);
    assert.equal(proBreakdown.mediaPct, 10);
    assert.equal(getDateGroupLabel(today), 'Today');
  });

  it('keeps distinct device options, disambiguates duplicate labels, counts items, and preserves color_slot parity', async () => {
    const { buildDeviceOptions } = await import('./feed-selectors.ts');
    const { DEVICE_PEER_COLORS } = await import('./constants.ts');
    const sampleItems = [
      {
        raw: { id: '1', kind: 'text', created_at: '2026-12-01T10:00:00Z', size_bytes: 10 },
        meta: { senderDeviceId: 'd1', senderLabel: 'Windows PC · Chrome' },
      },
      {
        raw: { id: '2', kind: 'text', created_at: '2026-12-01T10:01:00Z', size_bytes: 10 },
        meta: { senderDeviceId: 'd2', senderLabel: 'Windows PC · Chrome' },
      },
      {
        raw: { id: '3', kind: 'text', created_at: '2026-12-01T10:02:00Z', size_bytes: 10 },
        meta: {},
      },
    ] as unknown as Parameters<typeof buildDeviceOptions>[1];
    const opts = buildDeviceOptions(
      [
        { id: 'd1', label: 'Windows PC · Chrome', color_slot: 0 },
        { id: 'd2', label: 'Windows PC · Chrome', color_slot: 2 },
      ],
      sampleItems,
      'd1',
      'Windows PC · Chrome'
    );
    assert.equal(opts.length, 2);
    assert.equal(opts.find((o) => o.id === 'd1')?.label, 'Windows PC · Chrome');
    assert.equal(opts.find((o) => o.id === 'd2')?.label, 'Windows PC · Chrome (2)');
    assert.equal(opts.find((o) => o.id === 'd1')?.count, 2);
    assert.equal(opts.find((o) => o.id === 'd2')?.count, 1);
    assert.equal(opts.find((o) => o.id === 'd1')?.dotColor, '#2dd4bf');
    assert.equal(opts.find((o) => o.id === 'd2')?.dotColor, DEVICE_PEER_COLORS[2]);
  });

  it('orders the current device first while preserving relative peer order', async () => {
    const { orderDevicesCurrentFirst } = await import('./feed-selectors.ts');
    const devices = [
      { id: 'surface', label: 'Surface · Edge' },
      { id: 'peer-2', label: 'Work Laptop' },
      { id: 'iphone', label: 'iPhone · Safari' },
    ];
    assert.deepEqual(
      orderDevicesCurrentFirst(devices, 'iphone').map((d) => d.id),
      ['iphone', 'surface', 'peer-2']
    );
    assert.deepEqual(
      orderDevicesCurrentFirst(devices, 'surface').map((d) => d.id),
      ['surface', 'peer-2', 'iphone']
    );
    assert.deepEqual(
      orderDevicesCurrentFirst(devices, null).map((d) => d.id),
      ['surface', 'peer-2', 'iphone']
    );
  });

  it('formats remaining expiry time and flags urgent items under 24h', async () => {
    const { formatExpiryRemaining } = await import('./feed-selectors.ts');
    const now = Date.parse('2026-11-28T12:00:00.000Z');
    assert.deepEqual(formatExpiryRemaining(null, now), {
      label: 'Never expires',
      urgent: false,
    });
    assert.deepEqual(formatExpiryRemaining('2026-11-28T12:30:00.000Z', now), {
      label: '<1h left',
      urgent: true,
    });
    assert.deepEqual(formatExpiryRemaining('2026-11-28T18:00:00.000Z', now), {
      label: '6h left',
      urgent: true,
    });
    assert.deepEqual(formatExpiryRemaining('2026-12-01T12:00:00.000Z', now), {
      label: '3d left',
      urgent: false,
    });
  });

  it('determines own feed item consistently across active and disconnected devices', async () => {
    const { isOwnFeedItem } = await import('./feed-selectors.ts');
    const item = makeItem({ id: 'x', kind: 'text', title: 'hi' });
    item.meta.senderDeviceId = 'old-win';
    item.meta.senderLabel = 'Windows PC · Chrome';

    assert.equal(
      isOwnFeedItem(item, 'new-win', 'Windows PC · Chrome', [
        { id: 'new-win', label: 'Windows PC · Chrome' },
      ]),
      true
    );
    assert.equal(
      isOwnFeedItem(item, 'new-win', 'Windows PC · Chrome', [
        { id: 'new-win', label: 'Windows PC · Chrome' },
        { id: 'old-win', label: 'Windows PC · Chrome' },
      ]),
      false
    );
  });

  it('splits filename stem and extension and middle-truncates long bubble filenames', async () => {
    const { formatBubbleFileName, splitFileNameParts } = await import('./feed-selectors.ts');
    assert.deepEqual(splitFileNameParts('Blueprint.docx'), {
      stem: 'Blueprint',
      ext: '.docx',
    });
    assert.deepEqual(splitFileNameParts('README'), {
      stem: 'README',
      ext: '',
    });

    const longName =
      'SaaS Project Blueprint_ Cross-Platform File & Chat Sync App With Zero-Knowledge E2EE.docx';
    const formatted = formatBubbleFileName(longName, 50);
    assert.equal(formatted.endsWith('….docx'), true);
    assert.equal(formatted.length <= 50, true);
    assert.equal(formatBubbleFileName('short.pdf'), 'short.pdf');
  });

  it('parses persisted tab filters and falls back to all for invalid values', async () => {
    const { parseTabFilter } = await import('./feed-selectors.ts');
    assert.equal(parseTabFilter('all'), 'all');
    assert.equal(parseTabFilter('text'), 'text');
    assert.equal(parseTabFilter('media'), 'media');
    assert.equal(parseTabFilter('link'), 'link');
    assert.equal(parseTabFilter('file'), 'file');
    assert.equal(parseTabFilter('code'), 'code');
    assert.equal(parseTabFilter(null), 'all');
    assert.equal(parseTabFilter(undefined), 'all');
    assert.equal(parseTabFilter(''), 'all');
    assert.equal(parseTabFilter('bogus'), 'all');
  });

  it('computes countFeedKinds and computeVaultBreakdown identically for raw and decrypted items', async () => {
    const { countFeedKinds, computeVaultBreakdown } = await import('./feed-selectors.ts');
    const rawItems = [
      {
        id: '1',
        workspace_id: 'ws',
        kind: 'media' as const,
        encrypted_meta: 'm',
        encrypted_body: null,
        blob_key: 'b1',
        size_bytes: 2048,
        chunk_count: 1,
        expires_at: null,
        created_at: '2026-01-01T00:00:00.000Z',
      },
      {
        id: '2',
        workspace_id: 'ws',
        kind: 'text' as const,
        encrypted_meta: 'm',
        encrypted_body: 'b',
        blob_key: null,
        size_bytes: 256,
        chunk_count: 0,
        expires_at: null,
        created_at: '2026-01-01T00:00:01.000Z',
      },
    ];
    const decryptedItems = rawItems.map((raw) => ({ raw, meta: {}, bodyText: null }));

    assert.deepEqual(countFeedKinds(rawItems), countFeedKinds(decryptedItems));
    assert.deepEqual(computeVaultBreakdown(rawItems), computeVaultBreakdown(decryptedItems));
  });

  it('summarizes selective ZIP export categories and flags >4 GiB media/file selections', async () => {
    const { getExportZipCategory, summarizeExportSelection, ZIP32_MAX_BYTES } = await import(
      './feed-selectors.ts'
    );
    assert.equal(getExportZipCategory('code'), 'text');
    assert.equal(getExportZipCategory('link'), 'link');

    const items = [
      makeItem({ id: 'n1', kind: 'text', title: 'note', size_bytes: 120 }),
      makeItem({ id: 'c1', kind: 'code', title: 'code', size_bytes: 240 }),
      makeItem({ id: 'l1', kind: 'link', title: 'https://uselyga.com', size_bytes: 64 }),
      makeItem({ id: 'm1', kind: 'media', title: 'video.mov', size_bytes: ZIP32_MAX_BYTES + 10 }),
      makeItem({ id: 'f1', kind: 'file', title: 'doc.pdf', size_bytes: 5000 }),
    ];

    const withMedia = summarizeExportSelection(items, new Set(['text', 'media', 'link', 'file']));
    assert.equal(withMedia.byCategory.text.count, 2);
    assert.equal(withMedia.byCategory.link.count, 1);
    assert.equal(withMedia.byCategory.media.count, 1);
    assert.equal(withMedia.byCategory.file.count, 1);
    assert.equal(withMedia.selectedCount, 5);
    assert.equal(withMedia.exceedsZipLimit, true);

    const withoutMedia = summarizeExportSelection(items, new Set(['text', 'link', 'file']));
    assert.equal(withoutMedia.selectedCount, 4);
    assert.equal(withoutMedia.estimatedFileBytes, 5000);
    assert.equal(withMedia.exceedsZipLimit, true);
    assert.equal(withoutMedia.exceedsZipLimit, false);
  });

  it('builds kind-aware preview detail specs with expiry and full name', async () => {
    const { buildPreviewDetailSpecs } = await import('./feed-selectors.ts');
    const now = Date.UTC(2026, 0, 1, 0, 0, 0);

    const imgSpec = buildPreviewDetailSpecs({
      item: makeItem({
        kind: 'media',
        title: 'shot.png',
        mimeType: 'image/png',
        size_bytes: 62_464,
        expires_at: null,
      }),
      previewKind: 'image',
      previewText: null,
      mediaMeta: { width: 520, height: 498 },
      nowMs: now,
    });
    assert.equal(imgSpec.name, 'shot.png');
    assert.deepEqual(imgSpec.cells[1], { label: 'Dimensions', value: '520 × 498 · 0.3 MP' });
    assert.deepEqual(imgSpec.cells[3], { label: 'Expires', value: 'Never expires', tone: 'mint' });

    const videoSpec = buildPreviewDetailSpecs({
      item: makeItem({
        kind: 'media',
        title: 'clip.mov',
        mimeType: 'video/quicktime',
        size_bytes: 10_000_000,
        expires_at: new Date(now + 10 * 3_600_000).toISOString(),
      }),
      previewKind: 'video',
      previewText: null,
      mediaMeta: { width: 3840, height: 2160, durationSec: 84 },
      nowMs: now,
    });
    assert.deepEqual(videoSpec.cells[1], { label: 'Video', value: '3840 × 2160 · 1:24' });
    assert.deepEqual(videoSpec.cells[3], { label: 'Expires', value: '10h left', tone: 'amber' });

    const textSpec = buildPreviewDetailSpecs({
      item: makeItem({ kind: 'code', title: 'app.ts', mimeType: 'text/typescript', size_bytes: 120 }),
      previewKind: 'text',
      previewText: 'a\nb\nc',
      mediaMeta: null,
      nowMs: now,
    });
    assert.deepEqual(textSpec.cells[1], { label: 'Length', value: '3 lines · 5 ch' });

    const linkSpec = buildPreviewDetailSpecs({
      item: makeItem({
        kind: 'link',
        body: 'https://github.com/vercel/next.js',
        expires_at: new Date(now + 2 * 86_400_000).toISOString(),
      }),
      previewKind: null,
      previewText: null,
      mediaMeta: null,
      linkHostname: 'github.com',
      nowMs: now,
    });
    assert.equal(linkSpec.name, 'https://github.com/vercel/next.js');
    assert.deepEqual(linkSpec.cells[0], { label: 'Domain', value: 'github.com' });
    assert.deepEqual(linkSpec.cells[2], { label: 'Type', value: 'External link' });
    assert.deepEqual(linkSpec.cells[3], { label: 'Expires', value: '2d left', tone: 'default' });
  });

  it('detects HEIC/HEIF files and formats JPEG filenames', () => {
    assert.equal(isHeicFile('IMG_1042.HEIC', 'image/heic'), true);
    assert.equal(isHeicFile('photo.heif', ''), true);
    assert.equal(isHeicFile('blob-without-ext', 'image/heif-sequence'), true);
    assert.equal(isHeicFile('photo.jpg', 'image/jpeg'), false);
    assert.equal(isHeicFile('clip.mov', 'video/quicktime'), false);

    const heicItem = makeItem({
      kind: 'media',
      title: 'IMG_1042.HEIC',
      mimeType: 'image/heic',
      blob_key: 'ws_1_abc',
    });
    assert.equal(isHeicItem(heicItem), true);
    assert.equal(isHeicItem(makeItem({ kind: 'media', title: 'IMG_1042.HEIC', blob_key: null })), false);

    assert.equal(toJpegFileName('IMG_1042.HEIC'), 'IMG_1042.jpg');
    assert.equal(toJpegFileName('photo.heif'), 'photo.jpg');
    assert.equal(toJpegFileName('photo.jpg'), 'photo.jpg');
    assert.equal(toJpegFileName('untitled'), 'untitled.jpg');
    assert.equal(toJpegFileName(''), 'lyga-photo.jpg');
  });

  it('deduplicates ZIP entry paths case-insensitively', () => {
    const used = new Set<string>();
    assert.equal(deduplicateZipPath('Media/IMG_1.jpg', used), 'Media/IMG_1.jpg');
    assert.equal(deduplicateZipPath('Media/IMG_1.JPG', used), 'Media/IMG_1 (2).JPG');
    assert.equal(deduplicateZipPath('Media/IMG_1.jpg', used), 'Media/IMG_1 (3).jpg');
    assert.equal(deduplicateZipPath('Files/README', used), 'Files/README');
    assert.equal(deduplicateZipPath('Files/readme', used), 'Files/readme (2)');
  });
});
