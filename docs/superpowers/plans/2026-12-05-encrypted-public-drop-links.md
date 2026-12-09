# Encrypted Public Drop Links (`#key=`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship Pro-exclusive, end-to-end encrypted Public Drop Links (`/drop/[token]#key=...`) with instant zero-reupload sharing for 5 GB v2 files, safe re-encryption for `< 16 MiB` v1 files and text/link/code items, 1-click discoverability across `/app`, a fast Daylight Studio recipient page with streaming multi-GB downloads, and contextual Pro upgrade gating for Starter users.

**Architecture:**
- **Zero-leak cryptography:** Format v2 files (`>= 16 MiB` multipart) already use a per-file HKDF key (`HKDF(wmk, "lyga-v2:" + blobKey, "file-aes-gcm")`); exporting those raw 32 bytes as `#key=` enables instant sharing with zero re-upload and zero exposure of `#wmk=`. Format v1 files (`< 16 MiB`) and text/link/code items generate a fresh random 256-bit `dropKey` (re-encrypting v1 blobs into a dedicated `drop_<wsId>_<token>` object owned and cleaned up by the drop link).
- **Dual-backend persistence:** A new `drop_links` table (`supabase/migrations/0014_drop_links.sql`) with a matching local `.lyga-dev-data/` JSON adapter (`drop-link-store.ts`) keeps `pnpm.cmd test` and local Playwright E2E working without Supabase.
- **Public recipient & streaming:** `/drop/[token]` uses pure CSS Modules in the Daylight Studio Utility theme (zero Mantine bundle on public links), reuses `sw-preview.js` + `downloadV2Streamed` for multi-GB v2 Range streaming/downloads, enforces `Referrer-Policy: no-referrer` and `noindex, nofollow`, and blocks inline SVG/HTML execution.

**Tech Stack:** Next.js 16 (App Router, Turbopack), TypeScript, WebCrypto (`AES-GCM-256`, `HKDF-SHA-256`), Mantine UI (in `/app` only), CSS Modules (zero Tailwind), Supabase Postgres + RLS, Cloudflare R2 presigned URLs, Service Worker Range streaming (`public/sw-preview.js`), Node test runner (`node --test`), Playwright E2E.

**Spec:** Derived from `AGENTS.md`, `development.md` (Open Next Steps #2), and `.agents/product-marketing.md` (Pro Drop Links & brand voice).

---

## Global Constraints

- **Zero Tailwind CSS:** Mantine UI (`@mantine/core`, `@mantine/hooks`) in `/app` and CSS Modules only; `/drop/[token]` uses pure CSS Modules (no Mantine import) to keep recipient First Load JS minimal.
- **E2EE Key Discipline:** `#key=` and `#wmk=` MUST NEVER be sent to the server, logged, or leaked in `Referer` headers. `#wmk=` MUST NEVER be placed in a Drop Link URL.
- **Windows PowerShell:** Use `pnpm.cmd` for all test, typecheck, build, and E2E commands.
- **No Unapproved Push/PR/Deploy:** Keep all commits local on a feature branch until explicitly asked to push or open a PR.
- **Responsive & Touch Rules:** Verify `375px`, `390–430px`, `768px`, and `1280px+`; use `var(--app-height, 100dvh)`, `16px` mobile inputs, `44px` mobile tap targets, `min-width: 0` on flex/grid text containers, `@media (hover: hover) and (pointer: fine)` for hover-only effects, and colocate `@media` overrides near their base classes in `Workspace.module.css`.
- **Copy Voice:** Direct, practical, calm. Plain words ("End-to-end encrypted", "Decrypted in your browser"). Avoid buzzwords ("seamless", "revolutionary", "military-grade").

---

## Review Focus

The 5 highest-risk failure modes that must be pinned by tests in the owning tasks:

1. **Key/AAD isolation on public drops:** A `#key=` exported for a v2 file MUST decrypt that file's frames and its `DropLinkMeta`, MUST NOT decrypt a different `dropToken`'s metadata (AAD mismatch), and MUST NOT equal or reveal `#wmk=`. → *Pinned in Task 1 (`drop-crypto.test.ts`).*
2. **Plan enforcement & downgrade revocation:** A Starter (`free`) workspace MUST receive `403 { code: 'pro_required' }` on `POST /api/mvp/drop-links` and `POST /api/mvp/drop-links/upload-url`, while a downgraded/formerly-Pro user MUST still be allowed to `DELETE /api/mvp/drop-links/[id]` to revoke previously created links. → *Pinned in Task 3 (`drop-links-api.test.ts`).*
3. **Expired, revoked, and deleted-item links fail closed:** `GET /api/drop/[token]` and `GET /api/drop/[token]/download-url` MUST return `410` for expired or revoked links and `404` for unknown tokens or deleted parent items, and MUST never include `workspace_id`, `item_id`, or `blob_key` in the JSON payload. → *Pinned in Task 4 (`drop-public-api.test.ts`).*
4. **Malformed/missing `#key=` & active-content XSS on `/drop/[token]`:** Opening `/drop/[token]` without `#key=`, with a truncated/wrong `#key=`, or with an `.html`/`.svg` payload MUST show a calm recovery/error state (never crash) and MUST never render SVG/HTML inline as active content. → *Pinned in Task 6 (`drop-links.spec.ts`).*
5. **Service Worker endpoint allowlist on `sw-preview.js`:** Accepting a custom `downloadUrlEndpoint` in `REGISTER_STREAM` MUST strictly allow only relative `/api/mvp/download-url` or `/api/drop/<token>/download-url` paths so no arbitrary URL can be fetched by the SW. → *Pinned in Task 5 (`sw-preview-client.test.ts`).*

---

## File Structure

### New Files
- `supabase/migrations/0014_drop_links.sql` — `drop_links` table, indexes, RLS policies, and `increment_drop_download_count` RPC.
- `apps/web/src/lib/mvp/drop-crypto.ts` — `deriveFileKeyBytes`, `importRawAesKey`, `generateDropKey`, `encryptDropPayload`, `decryptDropPayload`, `buildDropLinkUrl`, `parseDropKeyFromHash`.
- `apps/web/src/lib/mvp/drop-crypto.test.ts` — Unit tests for v2 key derivation parity, v1/text drop encryption, AAD isolation, and hash parsing.
- `apps/web/src/lib/mvp/drop-link-store.ts` — Dual-backend (`Supabase` + `.lyga-dev-data/` local JSON) store for creating, listing, revoking, resolving public drop links, and atomic download counter increment.
- `apps/web/src/lib/mvp/drop-link-store.test.ts` — Unit tests for local adapter CRUD, expiry, revocation, `owns_blob` cleanup, and download count.
- `apps/web/src/app/api/mvp/drop-links/route.ts` — `GET` (list active workspace drop links) and `POST` (create Pro drop link).
- `apps/web/src/app/api/mvp/drop-links/upload-url/route.ts` — `POST` (allocate token + signed PUT URL for `< 16 MiB` v1 re-encrypted drop blob).
- `apps/web/src/app/api/mvp/drop-links/[id]/route.ts` — `DELETE` (revoke drop link + delete owned drop blob).
- `apps/web/src/app/api/drop/[token]/route.ts` — Public `GET` (resolve encrypted drop metadata/body; 404/410 enforcement).
- `apps/web/src/app/api/drop/[token]/download-url/route.ts` — Public `GET` (issue short-lived presigned download URL + increment `download_count` unless `?refresh=1`).
- `apps/web/src/app/api/mvp/drop-links/drop-links-api.test.ts` — Route-level tests for Pro gating, downgrade revoke, public 404/410, and zero-leak response shape.
- `apps/web/src/lib/mvp/drop-client.ts` — Client orchestration for creating Drop Links (v2 instant HKDF export vs v1 decrypt→re-encrypt→PUT vs text/link/code) and public decryption/download.
- `apps/web/src/components/mvp/CreateDropLinkModal.tsx` — Focused Pro modal for expiry selection (`24h` / `7d` / `Never`), creation progress, 1-click copy, and revoke.
- `apps/web/src/app/drop/[token]/page.tsx` — Public recipient server shell (metadata `noindex, nofollow`, renders `DropRecipientView`).
- `apps/web/src/app/drop/[token]/DropRecipientView.tsx` — Client E2EE decryption, inline preview (image/HEIC/video SW stream/audio/PDF/text/code), streaming download, and subtle Lyga footer CTA.
- `apps/web/src/app/drop/[token]/DropPage.module.css` — Daylight Studio Utility styling (`#FFFFFF`, `#F6F7F9`, `#115E59` Deep Spruce), responsive `375px`–`1280px+`.
- `apps/web/e2e/drop-links.spec.ts` — Playwright E2E (desktop + mobile) for Pro create→open `/drop/[token]#key=`→decrypt→download→revoke→410, plus Starter upgrade paywall flow.

### Modified Files
- `apps/web/src/lib/mvp/crypto.ts` — Export `deriveFileKeyBytes` (matching `deriveFileKey` HKDF params) so v2 key derivation stays single-source-of-truth.
- `apps/web/src/lib/mvp/constants.ts` — Add `DropLinkRecord`, `DropLinkExpiry` (`'24h' | '7d' | 'never'`), and `DropLinkPublicPayload` types.
- `apps/web/src/lib/mvp/key-store.ts` — Add `saveLocalDropKey(token, key)` / `getLocalDropKey(token)` / `deleteLocalDropKey(token)` (respecting `sharedDevice` mode) so users can re-copy active v1/text links on the creating device.
- `apps/web/src/lib/mvp/multipart-client.ts` — Allow `downloadV2Streamed` to accept an optional `overrideFileKey` + `resolveDownloadUrl` callback so `/drop/[token]` reuses the exact multi-GB streaming downloader.
- `apps/web/src/lib/mvp/sw-preview-client.ts` & `apps/web/public/sw-preview.js` — Add allowlisted `downloadUrlEndpoint` + direct `fileKey` support (`registerDropVideoStream`, `registerDropDownloadStream`).
- `apps/web/next.config.ts` — Add `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex, nofollow` headers for `/drop/:path*`.
- `apps/web/src/lib/mvp/workspace-client-store.tsx` & `apps/web/src/lib/mvp/useWorkspaceActions.ts` — Hold `dropLinks` state, `onShareItem(item)` handler (opens `CreateDropLinkModal` for Pro, or `ProUpgradeModal` with Drop Links context for Free), and `onRevokeDropLink(id)`.
- `apps/web/src/components/mvp/WorkspaceStream.tsx` — Add `Share link` button to desktop hover actions and mobile swipe tray, plus a subtle "Shared" indicator pill when an item has an active Drop Link.
- `apps/web/src/components/mvp/WorkspaceCategoryView.tsx` — Add `Share link` to the `⋯` Mantine `<Menu>` on rows/media tiles + active-share dot indicator.
- `apps/web/src/components/mvp/WorkspacePreviewModal.tsx` — Add `Share link` button next to `Download`.
- `apps/web/src/components/mvp/WorkspaceRailPanel.tsx` — Add collapsible **"Shared links"** section (active count, item label/expiry, download count, 1-click Copy for re-derivable/cached keys, 1-click Revoke).
- `apps/web/src/components/mvp/WorkspaceModals.tsx` — Extend `ProUpgradeModal` with optional `contextReason?: 'drop_link' | 'file_size' | 'storage' | 'devices'` banner + list **"Encrypted public Drop Links"** in the Pro feature list.
- `apps/web/src/components/DmFeedSection.tsx` — Add **"Share encrypted public links (up to 5 GB)"** to the Pro card checklist on `/`.
- `apps/web/src/app/app/page.tsx` & `apps/web/src/app/app/Workspace.module.css` — Wire `CreateDropLinkModal` and rail/badge styles (colocated `@media` rules).

---

## Task 1: Drop Link Cryptography (`drop-crypto.ts` + `crypto.ts` HKDF Export)

**Files:**
- Modify: `apps/web/src/lib/mvp/crypto.ts:60-85`
- Create: `apps/web/src/lib/mvp/drop-crypto.ts`
- Test: `apps/web/src/lib/mvp/drop-crypto.test.ts`

**Interfaces:**
- Consumes: `toBase64Url`, `fromBase64Url`, `encryptString`, `decryptString`, `importWorkspaceHkdfKey`, `deriveFileKey`, `encryptFileFrameV2`, `decryptFileFrameV2` from `./crypto.ts`.
- Produces:
  - `deriveFileKeyBytes(hkdfKey: CryptoKey, blobKey: string): Promise<Uint8Array>` (in `crypto.ts`)
  - `DropLinkMeta` (`{ title: string; fileName?: string; mimeType?: string; sizeBytes?: number; formatVersion: 0 | 1 | 2; totalChunks?: number }`)
  - `generateDropKey(): string`
  - `importRawAesKey(keyBase64Url: string): Promise<CryptoKey>`
  - `buildDropFieldAad(token: string, field: 'meta' | 'body'): string`
  - `encryptDropMeta(key: CryptoKey, meta: DropLinkMeta, token: string): Promise<string>`
  - `decryptDropMeta(key: CryptoKey, encryptedMeta: string, token: string): Promise<DropLinkMeta>`
  - `encryptDropBody(key: CryptoKey, body: string, token: string): Promise<string>`
  - `decryptDropBody(key: CryptoKey, encryptedBody: string, token: string): Promise<string>`
  - `buildDropLinkUrl(origin: string, token: string, keyBase64Url: string): string`
  - `parseDropKeyFromHash(hash: string): string | null`

- [ ] **Step 1: Write failing unit tests in `apps/web/src/lib/mvp/drop-crypto.test.ts`**

```ts
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decryptFileFrameV2,
  deriveFileKey,
  deriveFileKeyBytes,
  encryptFileFrameV2,
  generateWorkspaceKey,
  importWorkspaceHkdfKey,
  toBase64Url,
} from './crypto.ts';
import {
  buildDropLinkUrl,
  decryptDropBody,
  decryptDropMeta,
  encryptDropBody,
  encryptDropMeta,
  generateDropKey,
  importRawAesKey,
  parseDropKeyFromHash,
} from './drop-crypto.ts';

test('v2 derived fileKey bytes decrypt existing v2 frames without exposing wmk', async () => {
  const wmk = generateWorkspaceKey();
  const hkdf = await importWorkspaceHkdfKey(wmk);
  const blobKey = 'ws_test_12345';
  const internalKey = await deriveFileKey(hkdf, blobKey);
  const plain = new TextEncoder().encode('4k-video-frame-payload');
  const frame = await encryptFileFrameV2(internalKey, plain, 0, 1);

  const exportedBytes = await deriveFileKeyBytes(hkdf, blobKey);
  assert.equal(exportedBytes.byteLength, 32);
  const dropKeyStr = toBase64Url(exportedBytes);
  assert.notEqual(dropKeyStr, wmk);

  const recipientKey = await importRawAesKey(dropKeyStr);
  const decrypted = await decryptFileFrameV2(recipientKey, frame, 0, 1);
  assert.deepEqual(decrypted, plain);
});

test('drop metadata & body round-trip and reject cross-token AAD tampering', async () => {
  const keyStr = generateDropKey();
  const key = await importRawAesKey(keyStr);
  const meta = {
    title: 'Client Edit.mov',
    fileName: 'Client Edit.mov',
    mimeType: 'video/quicktime',
    sizeBytes: 1_500_000_000,
    formatVersion: 2 as const,
    totalChunks: 90,
  };
  const encMeta = await encryptDropMeta(key, meta, 'tok_a');
  const decMeta = await decryptDropMeta(key, encMeta, 'tok_a');
  assert.deepEqual(decMeta, meta);

  await assert.rejects(() => decryptDropMeta(key, encMeta, 'tok_b'));

  const encBody = await encryptDropBody(key, 'console.log("hi")', 'tok_a');
  assert.equal(await decryptDropBody(key, encBody, 'tok_a'), 'console.log("hi")');
  await assert.rejects(() => decryptDropBody(key, encBody, 'tok_b'));
});

test('buildDropLinkUrl and parseDropKeyFromHash handle valid and malformed hashes', () => {
  const keyStr = generateDropKey();
  const url = buildDropLinkUrl('https://uselyga.com', 'abc123', keyStr);
  assert.equal(url, `https://uselyga.com/drop/abc123#key=${keyStr}`);
  assert.equal(parseDropKeyFromHash(`#key=${keyStr}`), keyStr);
  assert.equal(parseDropKeyFromHash(`#foo=1&key=${keyStr}&bar=2`), keyStr);
  assert.equal(parseDropKeyFromHash(''), null);
  assert.equal(parseDropKeyFromHash('#key=short'), null);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/drop-crypto.test.ts`
Expected: FAIL (missing `deriveFileKeyBytes` and `./drop-crypto.ts`).

- [ ] **Step 3: Implement `deriveFileKeyBytes` in `apps/web/src/lib/mvp/crypto.ts` and create `apps/web/src/lib/mvp/drop-crypto.ts`**

- In `crypto.ts`, update `importWorkspaceHkdfKey` usages to include `'deriveBits'` alongside `'deriveKey'`, and add `deriveFileKeyBytes(hkdfKey, blobKey)` calling `crypto.subtle.deriveBits` with the exact same `salt` (`lyga-v2:${blobKey}`), `info` (`file-aes-gcm`), `hash: 'SHA-256'`, and `256` bits.
- In `drop-crypto.ts`, implement the exported helpers using `encryptString`/`decryptString` with AAD `lyga-drop-v1:${token}:${field}`; `parseDropKeyFromHash` validates base64url decodes to exactly 32 bytes.

- [ ] **Step 4: Run tests to verify pass**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/drop-crypto.test.ts src/lib/mvp/crypto.test.ts`
Expected: PASS (all tests green).

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/mvp/crypto.ts apps/web/src/lib/mvp/drop-crypto.ts apps/web/src/lib/mvp/drop-crypto.test.ts
git commit -m "feat(drop-links): add zero-leak v2 HKDF export and drop AAD crypto"
```

---

## Task 2: Database Migration (`0014_drop_links.sql`) & Dual-Backend `drop-link-store.ts`

**Files:**
- Create: `supabase/migrations/0014_drop_links.sql`
- Modify: `apps/web/src/lib/mvp/constants.ts`
- Create: `apps/web/src/lib/mvp/drop-link-store.ts`
- Test: `apps/web/src/lib/mvp/drop-link-store.test.ts`

**Interfaces:**
- Consumes: `getSupabaseAdmin` (`@/lib/supabase-admin`), `readLocalJson` / `mutateLocalJson` (`@/lib/local-json-store`), `deleteBlob` (`./blob-store.ts`), `FeedItemKind` (`./constants.ts`).
- Produces:
  - `DropLinkExpiry = '24h' | '7d' | 'never'` (in `constants.ts`)
  - `DropLinkRecord` (in `constants.ts`)
  - `DropLinkPublicPayload` (`{ token, kind, formatVersion, encryptedMeta, encryptedBody, sizeBytes, chunkCount, expiresAt, downloadCount }`)
  - `createDropLink(input: CreateDropLinkInput): Promise<CreateDropLinkResult>`
  - `listWorkspaceDropLinks(workspaceId: string): Promise<DropLinkSummary[]>`
  - `revokeDropLink(workspaceId: string, dropLinkId: string): Promise<{ ok: true; ownedBlobKey: string | null } | { ok: false; reason: 'not_found' }>`
  - `getPublicDropLink(token: string): Promise<{ ok: true; record: DropLinkRecord } | { ok: false; reason: 'not_found' | 'expired' | 'revoked' }>`
  - `incrementDropDownloadCount(dropLinkId: string): Promise<void>`
  - `computeDropExpiresAt(expiry: DropLinkExpiry, nowMs?: number): string | null`

- [ ] **Step 1: Write failing tests in `apps/web/src/lib/mvp/drop-link-store.test.ts`**

Pin all local-adapter behaviors using a temp `LYGA_MVP_DIR`:
1. `createDropLink` persists record and `listWorkspaceDropLinks` returns active links ordered newest-first.
2. `getPublicDropLink` returns `{ ok: true, record }` for active link, `{ ok: false, reason: 'expired' }` when `expires_at` is in the past, `{ ok: false, reason: 'revoked' }` after `revokeDropLink`, and `{ ok: false, reason: 'not_found' }` for unknown tokens.
3. `revokeDropLink` returns `ownedBlobKey` when `owns_blob: true` (v1) and `null` when `owns_blob: false` (v2), and refuses revoking a link owned by another workspace (`not_found`).
4. `incrementDropDownloadCount` increments `download_count` from `0` → `1` → `2`.
5. `computeDropExpiresAt('24h')` = `+24h`, `'7d'` = `+7d`, `'never'` = `null`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/drop-link-store.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Create `supabase/migrations/0014_drop_links.sql`, update `constants.ts`, and implement `drop-link-store.ts`**

- Migration `0014_drop_links.sql`:
  - `create table if not exists public.drop_links (...)` with `workspace_id references public.workspaces(id) on delete cascade`, `item_id references public.feed_items(id) on delete cascade`, `token text not null unique`, `owns_blob boolean not null default false`, `download_count integer not null default 0`, `expires_at timestamptz`, `revoked_at timestamptz`.
  - Enable RLS (`alter table public.drop_links enable row level security;`) with no `anon`/`authenticated` policies (service-role only via API routes).
  - Add `create or replace function public.increment_drop_download_count(p_drop_id uuid) returns void ...` for atomic counter increments.
- `drop-link-store.ts`:
  - Mirror the Supabase-when-configured / local-JSON-fallback pattern used in `qr-login-store.ts` and `device-approve-store.ts`.
  - Generate 128-bit URL-safe tokens via `randomBytes(16).toString('base64url')` when not pre-allocated.

- [ ] **Step 4: Run test to verify pass**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/drop-link-store.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add supabase/migrations/0014_drop_links.sql apps/web/src/lib/mvp/constants.ts apps/web/src/lib/mvp/drop-link-store.ts apps/web/src/lib/mvp/drop-link-store.test.ts
git commit -m "feat(drop-links): add 0014_drop_links migration and dual-backend drop-link store"
```

---

## Task 3: Authenticated Pro Workspace APIs (`/api/mvp/drop-links/*`)

**Files:**
- Create: `apps/web/src/app/api/mvp/drop-links/route.ts`
- Create: `apps/web/src/app/api/mvp/drop-links/upload-url/route.ts`
- Create: `apps/web/src/app/api/mvp/drop-links/[id]/route.ts`
- Test: `apps/web/src/app/api/mvp/drop-links/drop-links-api.test.ts`

**Interfaces:**
- Consumes: `withWorkspaceSession` (`@/lib/mvp/api-context`), `getWorkspaceQuotaSummary` / `getItemBlobKeyForDevice` (`@/lib/mvp/workspace-store`), `createUploadUrl` / `deleteBlob` / `getBlobByteLength` (`@/lib/mvp/blob-store`), `drop-link-store.ts`, `computeSinglePartEncryptedBytes` / `MULTIPART_THRESHOLD_BYTES` (`@/lib/mvp/constants`).
- Produces HTTP contracts:
  - `GET /api/mvp/drop-links` → `200 { dropLinks: DropLinkSummary[] }`
  - `POST /api/mvp/drop-links/upload-url` `{ sizeBytes: number }` → `200 { token, blobKey, uploadUrl, mode }` (or `403 { error, code: 'pro_required' }`)
  - `POST /api/mvp/drop-links` `{ itemId, token?, expiry, formatVersion, encryptedMeta, encryptedBody?, dropBlobKey? }` → `201 { dropLink: DropLinkSummary }` (or `403 { error, code: 'pro_required' }`, `404` if item not in workspace, `400` if blobKey doesn't match workspace prefix `drop_${workspaceId}_${token}`)
  - `DELETE /api/mvp/drop-links/[id]` → `200 { ok: true }` (allowed for both Pro and downgraded Free workspaces so users can always revoke existing links!)

- [ ] **Step 1: Write failing tests in `apps/web/src/app/api/mvp/drop-links/drop-links-api.test.ts`**

Test via direct route handler invocation with local workspace fixture:
1. Starter (`free`) workspace calling `POST /api/mvp/drop-links` or `POST /api/mvp/drop-links/upload-url` receives `403` with `code: 'pro_required'`.
2. Pro workspace creating a v2 Drop Link succeeds (`201`), binds `blob_key` to the verified `feed_items.blob_key` (`owns_blob: false`), and appears in `GET /api/mvp/drop-links`.
3. Pro workspace attempting to pass an arbitrary `dropBlobKey` from another workspace receives `400`.
4. Downgraded workspace (`plan: 'free'`) calling `DELETE /api/mvp/drop-links/[id]` on its own previously created link succeeds (`200`) and deletes owned v1 drop blobs while preserving v2 workspace blobs.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/app/api/mvp/drop-links/drop-links-api.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the 3 authenticated route handlers**

- Always set `Cache-Control: private, no-store`.
- For `POST /api/mvp/drop-links/upload-url`: verify `plan === 'pro'`, verify `sizeBytes > 0 && sizeBytes <= MULTIPART_THRESHOLD_BYTES`, allocate 128-bit `token`, compute `blobKey = drop_${session.workspaceId}_${token}`, and sign exact `ContentLength = computeSinglePartEncryptedBytes(sizeBytes)`.
- For `POST /api/mvp/drop-links`: verify `plan === 'pro'`, verify `itemId` belongs to `session.workspaceId`, validate `expiry` in `['24h', '7d', 'never']`. For `formatVersion === 2`, fetch `blobKey` from the item (`ownsBlob = false`). For `formatVersion === 1`, verify `dropBlobKey === drop_${session.workspaceId}_${token}` and `getBlobByteLength(dropBlobKey) !== null` (`ownsBlob = true`).
- For `DELETE /api/mvp/drop-links/[id]`: revoke in store; if `ownedBlobKey` returned, call `deleteBlob(ownedBlobKey)` inside `after()` or awaited best-effort cleanup.

- [ ] **Step 4: Run test to verify pass**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/app/api/mvp/drop-links/drop-links-api.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/app/api/mvp/drop-links/
git commit -m "feat(drop-links): add authenticated Pro create, upload-url, list, and revoke APIs"
```

---

## Task 4: Public Recipient APIs (`/api/drop/[token]` & `/download-url`) + Security Headers

**Files:**
- Create: `apps/web/src/app/api/drop/[token]/route.ts`
- Create: `apps/web/src/app/api/drop/[token]/download-url/route.ts`
- Modify: `apps/web/next.config.ts` (add `/drop/:path*` headers: `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`)
- Test: `apps/web/src/app/api/drop/[token]/drop-public-api.test.ts`

**Interfaces:**
- Consumes: `getPublicDropLink`, `incrementDropDownloadCount` (`@/lib/mvp/drop-link-store`), `createDownloadUrl` (`@/lib/mvp/blob-store`).
- Produces HTTP contracts:
  - `GET /api/drop/[token]` → `200 DropLinkPublicPayload` | `404 { error: 'Link not found.' }` | `410 { error: 'This link has expired or been revoked.', reason: 'expired' | 'revoked' }`
  - `GET /api/drop/[token]/download-url[?refresh=1]` → `200 { downloadUrl: string, mode: 'r2' | 'local' }` | `404` | `410`

- [ ] **Step 1: Write failing tests in `apps/web/src/app/api/drop/[token]/drop-public-api.test.ts`**

1. Active token returns `200` with `encryptedMeta`, `formatVersion`, `sizeBytes`, `chunkCount`, `expiresAt`, `downloadCount` — and explicitly asserts `'workspace_id' in body === false`, `'item_id' in body === false`, `'blob_key' in body === false`.
2. Expired token returns `410` (`reason: 'expired'`); revoked token returns `410` (`reason: 'revoked'`); unknown token returns `404`.
3. `GET /api/drop/[token]/download-url` increments `download_count` by 1, while `GET /api/drop/[token]/download-url?refresh=1` issues a URL without incrementing `download_count`.
4. Text-only drop link (`blob_key === null`) calling `/download-url` returns `404`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/app/api/drop/[token]/drop-public-api.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `/api/drop/[token]/route.ts`, `/api/drop/[token]/download-url/route.ts`, and update `next.config.ts`**

- Validate `token` format (`/^[A-Za-z0-9_-]{16,64}$/`) before hitting the store.
- Set `Cache-Control: private, no-store` and `Referrer-Policy: no-referrer` on responses.
- In `apps/web/next.config.ts`, add a `headers()` entry for `source: '/drop/:path*'` with `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex, nofollow`.

- [ ] **Step 4: Run test to verify pass**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/app/api/drop/[token]/drop-public-api.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/app/api/drop/ apps/web/next.config.ts
git commit -m "feat(drop-links): add public drop resolve/download-url APIs and no-referrer headers"
```

---

## Task 5: Client Drop Orchestration (`drop-client.ts`) & Multi-GB Streaming Reuse (`sw-preview.js` / `multipart-client.ts`)

**Files:**
- Create: `apps/web/src/lib/mvp/drop-client.ts`
- Modify: `apps/web/src/lib/mvp/key-store.ts` (add `saveLocalDropKey`, `getLocalDropKey`, `deleteLocalDropKey`)
- Modify: `apps/web/src/lib/mvp/multipart-client.ts:521-608` (optional `overrideFileKey` + `resolveDownloadUrl` on `downloadV2Streamed`)
- Modify: `apps/web/src/lib/mvp/sw-preview-client.ts` & `apps/web/public/sw-preview.js` (allowlisted `downloadUrlEndpoint` + direct `fileKey` registration)
- Test: `apps/web/src/lib/mvp/sw-preview-client.test.ts`

**Interfaces:**
- Consumes: `drop-crypto.ts`, `workspace-blobs.ts` (`fetchDecryptedPlainBlob`), `multipart-client.ts` (`downloadV2Streamed`), `sw-preview-client.ts`.
- Produces:
  - `isAllowedSwDownloadEndpoint(endpoint: string): boolean` (exported pure validator: allows only `/api/mvp/download-url?id=...` or `/api/drop/<token>/download-url`)
  - `registerDropVideoStream(token: string, fileKey: CryptoKey, meta: DropLinkMeta, totalChunks: number): Promise<string | null>`
  - `registerDropDownloadStream(token: string, fileKey: CryptoKey, meta: DropLinkMeta, totalChunks: number): Promise<string | null>`
  - `createDropLinkForItem(params: { item, cryptoKey, hkdfKey, expiry, onProgress? }): Promise<{ ok: true; dropLink: DropLinkSummary; shareUrl: string; keyBase64Url: string } | { ok: false; code?: 'pro_required'; error: string }>`
  - `resolveShareUrlForActiveDropLink(params: { dropLink, item?, hkdfKey? }): Promise<string | null>` (re-derives v2 key on the fly via HKDF, or reads local `key-store` for v1/text!)

- [ ] **Step 1: Write failing unit tests in `apps/web/src/lib/mvp/sw-preview-client.test.ts`**

Test `isAllowedSwDownloadEndpoint`:
- Accepts `/api/mvp/download-url?id=123` and `/api/drop/abcDEF_1234567890/download-url`.
- Rejects `https://evil.com/x`, `//evil.com/x`, `/api/drop/../mvp/workspace`, `/api/billing/checkout`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/sw-preview-client.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `sw-preview.js` + `sw-preview-client.ts`, extend `multipart-client.ts` + `key-store.ts`, and create `drop-client.ts`**

- In `public/sw-preview.js`: accept optional `downloadUrlEndpoint` in `REGISTER_STREAM`, validate it matches `/^\/api\/(?:mvp\/download-url\?id=[A-Za-z0-9_-]+|drop\/[A-Za-z0-9_-]{16,64}\/download-url)$/` before storing, and append `&refresh=1` / `?refresh=1` on 401/403 URL refreshes so range seeks don't inflate `download_count`.
- In `drop-client.ts`:
  - **v2 file:** `deriveFileKeyBytes(hkdfKey, item.raw.blob_key)` → `toBase64Url` → `POST /api/mvp/drop-links` (instant!).
  - **v1 file (`< 16 MiB`):** `fetchDecryptedPlainBlob` → `generateDropKey` → `encryptFileChunked` → `POST /api/mvp/drop-links/upload-url` → `PUT` encrypted blob → `POST /api/mvp/drop-links` → `saveLocalDropKey(token, key)`.
  - **text/link/code:** `generateDropKey` → `encryptDropMeta` + `encryptDropBody` → `POST /api/mvp/drop-links` → `saveLocalDropKey(token, key)`.

- [ ] **Step 4: Run tests + typecheck**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/sw-preview-client.test.ts src/lib/mvp/multipart-client.test.ts; pnpm.cmd typecheck`
Expected: PASS + zero TS errors.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/public/sw-preview.js apps/web/src/lib/mvp/sw-preview-client.ts apps/web/src/lib/mvp/sw-preview-client.test.ts apps/web/src/lib/mvp/multipart-client.ts apps/web/src/lib/mvp/key-store.ts apps/web/src/lib/mvp/drop-client.ts
git commit -m "feat(drop-links): add client drop creation and multi-GB SW streaming reuse"
```

---

## Task 6: Public Recipient Page (`/drop/[token]`)

**Files:**
- Create: `apps/web/src/app/drop/[token]/page.tsx`
- Create: `apps/web/src/app/drop/[token]/DropRecipientView.tsx`
- Create: `apps/web/src/app/drop/[token]/DropPage.module.css`

**Interfaces:**
- Consumes: `GET /api/drop/[token]`, `GET /api/drop/[token]/download-url`, `drop-crypto.ts`, `decryptFileChunked` (`crypto.ts`), `downloadV2Streamed` (`multipart-client.ts`), `registerDropVideoStream` / `registerDropDownloadStream` (`sw-preview-client.ts`), `isSafeExternalOpenMime` / `formatBytes` (`feed-selectors.ts`), `convertHeicIfNeeded` (`workspace-blobs.ts`).
- Produces: Public route `/drop/[token]` with `robots: { index: false, follow: false }` metadata.

- [ ] **Step 1: Build `apps/web/src/app/drop/[token]/page.tsx`, `DropRecipientView.tsx`, and `DropPage.module.css`**

- **Theme:** Daylight Studio Utility (`#FFFFFF` card, `#F6F7F9` canvas, `#115E59` Deep Spruce primary button, `1px` crisp borders, pure CSS Modules — zero Mantine).
- **States:**
  1. **Loading / Decrypting:** Calm skeleton + *"Decrypting in your browser…"*
  2. **Missing or invalid `#key=`:** Clear message *"This link is missing its decryption key. Ask the sender to copy the full link."* (no crash).
  3. **Expired / Revoked (`410`) or Not Found (`404`):** Clean empty state (*"This Drop Link has expired or been revoked"*).
  4. **Decrypted Ready:**
     - Header with Lyga brand mark + `End-to-end encrypted · Decrypted in your browser` pill.
     - File card showing filename (extension-preserving truncation), exact size, expiry badge (*"Expires in 6 days"* or *"Doesn't expire"*), and primary **"Download"** button (`min-height: 44px`).
     - Inline preview where safe:
       - Images (with `heic2any` fallback for `.HEIC`), audio, PDF (if `isSafeExternalOpenMime` & `<= 25 MB`), and **v2 video Range streaming** via `registerDropVideoStream`.
       - Text/code/link: read-only preview block with 1-click **"Copy"** button (safe `https?://` Open Link button for `kind === 'link'`).
       - Active HTML/SVG (`!isSafeExternalOpenMime`): **download-only**, never rendered inline.
     - Subtle calm footer: *"Sent with Lyga — Move 5 GB files between phone and computer without compression →"* linking to `/`.

- [ ] **Step 2: Verify typecheck and production build**

Run: `pnpm.cmd typecheck; pnpm.cmd build`
Expected: Both exit `0` with `/drop/[token]` compiled cleanly.

- [ ] **Step 3: Commit**

```powershell
git add apps/web/src/app/drop/
git commit -m "feat(drop-links): add Daylight Studio public /drop/[token] recipient page"
```

---

## Task 7: Workspace Discoverability UI, `CreateDropLinkModal`, Right Rail & Pro Paywall Wiring

**Files:**
- Create: `apps/web/src/components/mvp/CreateDropLinkModal.tsx`
- Modify: `apps/web/src/components/mvp/WorkspaceModals.tsx` (`ProUpgradeModal` contextual `contextReason` + Pro feature bullet)
- Modify: `apps/web/src/components/mvp/WorkspaceStream.tsx` (desktop hover `Share link` button, mobile swipe tray `Share` button, subtle `"Shared"` pill on items with an active Drop Link)
- Modify: `apps/web/src/components/mvp/WorkspaceCategoryView.tsx` (`Share link` in `⋯` menu + active-share indicator)
- Modify: `apps/web/src/components/mvp/WorkspacePreviewModal.tsx` (`Share link` button next to `Download`)
- Modify: `apps/web/src/components/mvp/WorkspaceRailPanel.tsx` (collapsible **"Shared links"** section showing active links, expiry, download count, 1-click Copy, and 1-click Revoke)
- Modify: `apps/web/src/lib/mvp/workspace-client-store.tsx`, `apps/web/src/lib/mvp/useWorkspaceActions.ts`, `apps/web/src/app/app/page.tsx`, `apps/web/src/app/app/Workspace.module.css`
- Modify: `apps/web/src/components/DmFeedSection.tsx` (add Drop Links bullet to Pro card on `/`)

**Interfaces:**
- Consumes: `drop-client.ts`, `GET /api/mvp/drop-links`, `DELETE /api/mvp/drop-links/[id]`.
- Produces: Seamless 1-click share UX across every view in `/app` + contextual Pro upgrade prompt for Starter users.

- [ ] **Step 1: Create `apps/web/src/components/mvp/CreateDropLinkModal.tsx`**

- Expiry pills: `24 hours` · `7 days` (default) · `Never`.
- If item already has an active Drop Link, show the active link immediately with **Copy link** (re-derived for v2 or cached for v1/text), **Open**, expiry/download count, **Revoke link**, or **"Create another link"**.
- Clicking **"Create & copy link"** calls `createDropLinkForItem`, shows encryption/upload progress for v1 files, auto-copies to clipboard, and announces `"Link copied"` (`aria-live="polite"`).

- [ ] **Step 2: Wire `dropLinks` state + `onShareItem` + `onRevokeDropLink` in `useWorkspaceActions.ts`, `workspace-client-store.tsx`, and `app/page.tsx`**

- Fetch `GET /api/mvp/drop-links` alongside initial workspace sync (and refresh after create/revoke).
- When `onShareItem(item)` is called:
  - If `workspace?.plan === 'pro'`: open `CreateDropLinkModal` for `item`.
  - If `workspace?.plan !== 'pro'`: open `ProUpgradeModal` with `contextReason="drop_link"` (calm banner: *"Share encrypted Drop Links up to 5 GB with Pro"* — never a dead/hidden button).

- [ ] **Step 3: Add discoverable entry points in `WorkspaceStream.tsx`, `WorkspaceCategoryView.tsx`, `WorkspacePreviewModal.tsx`, `WorkspaceRailPanel.tsx`, `WorkspaceModals.tsx`, and `DmFeedSection.tsx`**

- Keep desktop hover buttons under `@media (hover: hover) and (pointer: fine)` and colocate mobile `@media` rules in `Workspace.module.css`.
- Ensure all mobile touch buttons are `min-height: 44px`.

- [ ] **Step 4: Run unit tests, typecheck, and build**

Run: `pnpm.cmd test; pnpm.cmd typecheck; pnpm.cmd build`
Expected: All pass with 0 errors.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/components/ apps/web/src/lib/mvp/ apps/web/src/app/app/
git commit -m "feat(drop-links): wire 1-click Share Link UI, Shared Links rail, and Pro paywall"
```

---

## Task 8: End-to-End Verification (`drop-links.spec.ts`), Responsive Check & `development.md` Update

**Files:**
- Create: `apps/web/e2e/drop-links.spec.ts`
- Modify: `development.md` (Changelog + Open Next Steps)

- [ ] **Step 1: Write Playwright E2E spec `apps/web/e2e/drop-links.spec.ts`**

Cover both desktop (`chromium`) and mobile (`mobile-chromium`, `390×844`):
1. **Starter user paywall:** Upload a file on Free workspace → click `Share link` → verify `ProUpgradeModal` opens with Drop Links copy (and API returns `403 pro_required`).
2. **Pro user full Drop Link lifecycle:** Upgrade test workspace to Pro → upload a file and a text note → open `Share link` → select `7 days` → create link → open generated `/drop/[token]#key=...` in a fresh incognito browser context (no cookies!) → verify filename & decrypted content appear → click Download → verify download succeeds & `download_count` increments → open `/drop/[token]` *without* `#key=` and verify calm missing-key error → return to `/app`, click **Revoke** in Shared Links rail → reload `/drop/[token]#key=...` → verify `410` expired/revoked state.
3. **XSS guardrail:** Create a Drop Link for an `.svg` file → open `/drop/[token]#key=...` → assert no inline `<svg>` or `<iframe src="blob:...">` renders the uploaded SVG; only Download button is shown.

- [ ] **Step 2: Run full verification suite**

Run:
```powershell
pnpm.cmd test
pnpm.cmd typecheck
pnpm.cmd build
pnpm.cmd test:e2e -- drop-links.spec.ts
```
Expected: All unit tests, typecheck, production build, and desktop + mobile E2E tests PASS.

- [ ] **Step 3: Update `development.md` Changelog & Open Next Steps, then commit**

```powershell
git add apps/web/e2e/drop-links.spec.ts development.md
git commit -m "test(drop-links): add desktop & mobile E2E suite and update development.md"
```

---

## Pre-PR Verification Gate
Before opening any PR or merging:
1. Run full `pnpm.cmd test`, `pnpm.cmd typecheck`, `pnpm.cmd build`, and `pnpm.cmd test:e2e`.
2. Run the `qa` subagent to verify desktop + mobile (`375px`, `390px`, `768px`, `1280px`), cookies/no-referrer headers, and missing tests.
3. Run the `principal-reviewer` subagent and resolve any findings until `APPROVE`.
