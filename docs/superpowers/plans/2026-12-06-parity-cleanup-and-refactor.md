# Lyga Full-Stack Parity, Cleanup & Simplification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restore 100% parity across product copy, tier limits, Drop Links, API/DB defaults, and CI; eliminate dead code, leftover v1 encryption plumbing, and 102 unused CSS classes; and simplify oversized workspace modules along clean deep-module seams.

**Architecture:** Seven independently testable, commit-sized tasks ordered from lowest-risk toolchain/copy parity up through shared backend/client deep modules, dead-code removal, CSS pruning, and `WorkspaceClient` decomposition. Every behavioral change follows TDD using Node's built-in test runner (`node --test "src/**/*.test.ts"`), followed by `next typegen && tsc --noEmit`, `pnpm build`, and targeted Playwright E2E verification.

**Tech Stack:** Next.js 16 (App Router, Turbopack), TypeScript 7, Mantine UI 9 + CSS Modules (zero Tailwind CSS), Supabase Postgres/RLS, Cloudflare R2 / local fallback, Node `--test`, Playwright.

**Spec:** Derived from the 2026-12-06 full-repository deep dive against canonical sources `apps/web/src/lib/pricingplan.ts`, `apps/web/src/lib/mvp/constants.ts`, `apps/web/src/lib/mvp/drop-policy.ts`, `AGENTS.md`, and `AGENTS.local.md`.

## Global Constraints

- **Zero Tailwind CSS:** Use Mantine UI (`@mantine/core`, `@mantine/hooks`) and CSS Modules only.
- **Canonical Tier Limits (`PLANS` in `apps/web/src/lib/pricingplan.ts`):** Starter Free = `£0/mo`, `250 MB`/file, `1 GB` storage, `3 days` file expiry, `2` devices, `1` active `1h`/`24h` single-item Drop Link (`<= 250 MB`); Pro = `£5/mo` Early Bird (`£8/mo` regular) / `£45/year` (`£3.75/mo`, `Save 25%`), `5 GB`/file, `100 GB` persistent vault (`Never` expires), `5` devices, unlimited Drop Links (albums up to 50 items, burn caps, passcodes, `7d`/`never`/custom expiry), 1-click HEIC → JPG, and Desktop Save to Folder / Auto-Save.
- **Canonical Encryption & Chunking (`constants.ts`):** All file blobs use E2EE v2 (`formatVersion: 2`) with `16 MiB` (`16 * 1024 * 1024`) frames and per-file HKDF subkeys. Workspace Master Keys (`#wmk=`) and Drop Link keys (`#key=`) never leave the client or URL `#` fragment.
- **Copy Voice:** Direct, practical, calm. Plain English; avoid buzzwords (`seamless`, `revolutionary`, `military-grade`).
- **Responsive & Touch Guardrails:** Wrap `:hover` rules in `@media (hover: hover) and (pointer: fine)`; never use `100vh`; colocate `@media` overrides near their base classes.
- **Windows PowerShell:** Use `pnpm.cmd` when `.ps1` execution policy blocks `pnpm`.
- **No Unapproved Push/PR/Deploy:** Keep all commits local on the working branch until explicitly instructed.

## Review Focus

- **Album Drop Link large-file streaming (`> 16 MiB`):** A recipient downloading a 500 MB multi-chunk video from an album Drop Link must stream directly to disk (`saveToDisk: true` / SW stream) rather than buffering the entire plaintext in RAM, while single-chunk (`<= 16 MiB`) album items still download directly via `<a download>` without prompting for a save-file picker.
- **Local blob `Range` edge cases:** Out-of-bounds (`start >= totalSize`), reversed (`end < start`), or non-safe-integer `Range` headers on `/api/mvp/blobs/[key]` must return `416` with `Content-Range: bytes */<totalSize>`, matching `/api/drop/[token]/blob`.
- **Free-tier Darkroom Share flow:** Clicking Share on a file inside `WorkspacePreviewModal` on a Free account with 0 active Drop Links must open `CreateDropLinkModal` without unexpectedly closing the preview first; if the user later clicks a Pro-only option (`7d`, passcode, burn), `onRequirePro` handles transitioning to `ProUpgradeModal`.
- **SQL migration safety:** Updating `workspaces.storage_limit_bytes` column `DEFAULT` to `1073741824` (1 GB) must only affect new inserts that omit the column and must never mutate existing workspace rows.
- **CSS pruning zero-regression:** Removing the 102 unused classes from `Workspace.module.css` must not break any dynamic class lookup (`styles[key]`), responsive breakpoint (`375px`, `390×844`, `768px`, `1280px+`), or Playwright visual/layout assertion.

---

### Task 1: Toolchain, Typegen & CI Branch Parity

**Files:**
- Modify: `apps/web/package.json:5-12`
- Modify: `.github/workflows/ci.yml:3-8`
- Modify: `apps/web/src/lib/hosts.ts:189-197`
- Test: `apps/web/src/lib/hosts.test.ts` (if present) or verify via `pnpm.cmd typecheck` and `pnpm.cmd test`

**Interfaces:**
- Consumes: Next.js 16 `next typegen` CLI and `resolveHostProxyAction` in `apps/web/src/lib/hosts.ts`.
- Produces: Deterministic `pnpm typecheck` (`next typegen && tsc --noEmit`) that regenerates `.next/types` before `tsc`, CI coverage on both `main` and `pre-prod`, and removal of the deleted `/try` redirect in `hosts.ts`.

- [ ] **Step 1: Verify current `pnpm.cmd typecheck` fails on stale `.next/types` and check `hosts.ts` tests**

Run: `pnpm.cmd test`
Expected: 224/224 pass; inspect whether any test references `/try` in `hosts.ts`.

- [ ] **Step 2: Update `apps/web/package.json` `typecheck` script**

Change `"typecheck": "tsc --noEmit"` to:
```json
"typecheck": "next typegen && tsc --noEmit"
```

- [ ] **Step 3: Update `.github/workflows/ci.yml` branch triggers**

Update both `push.branches` and `pull_request.branches` from `[main]` to `[main, pre-prod]`.

- [ ] **Step 4: Remove dead `/try` check from `apps/web/src/lib/hosts.ts:190`**

Change:
`if (pathname === '/drop' || pathname.startsWith('/drop/') || pathname === '/try')`
to:
`if (pathname === '/drop' || pathname.startsWith('/drop/'))`

- [ ] **Step 5: Verify `typecheck` and `test` pass**

Run: `pnpm.cmd typecheck; pnpm.cmd test`
Expected: `next typegen` succeeds, `tsc --noEmit` exits 0, all unit tests pass.

- [ ] **Step 6: Commit**

```bash
git add apps/web/package.json .github/workflows/ci.yml apps/web/src/lib/hosts.ts
git commit -m "chore(ci): run next typegen in typecheck, trigger CI on pre-prod, drop dead /try route"
```

---

### Task 2: Product Copy, Tier Limits & Legal Page Parity

**Files:**
- Modify: `apps/web/src/components/DmFeedSection.tsx:482-509,583-677`
- Modify: `apps/web/src/lib/mvp/upgrade-context.ts:80-183`
- Modify: `apps/web/src/components/mvp/WorkspaceModals.tsx:550-555`
- Modify: `apps/web/src/app/privacy/page.tsx:18-68`
- Modify: `apps/web/src/app/terms/page.tsx:18-58`
- Test: `apps/web/src/lib/mvp/upgrade-context.test.ts`

**Interfaces:**
- Consumes: `PLANS` from `apps/web/src/lib/pricingplan.ts`, `FREE_MAX_ACTIVE_DROP_LINKS` from `apps/web/src/lib/mvp/drop-policy.ts`.
- Produces: Single-source-of-truth tier numbers and shipped Pro/Free feature copy across Landing, `ProUpgradeModal`, `buildUpgradePromptCopy`, `/privacy`, and `/terms`.

- [ ] **Step 1: Add/verify unit test assertions in `apps/web/src/lib/mvp/upgrade-context.test.ts`**

Add a test asserting `buildUpgradePromptCopy` CTA labels interpolate `PLANS.pro.maxFileLabel`, `PLANS.pro.maxStorageLabel`, and `PLANS.pro.maxDevices` (not stale hardcoded numbers).

- [ ] **Step 2: Run unit test to verify baseline**

Run: `node --test apps/web/src/lib/mvp/upgrade-context.test.ts`
Expected: PASS (baseline) or FAIL if checking newly added assertions.

- [ ] **Step 3: Update `apps/web/src/lib/mvp/upgrade-context.ts` to derive all CTA labels from `PLANS`**

Replace hardcoded `'5 GB'`, `'100 GB'`, `'5 devices'` in `ctaLabel` strings (lines 84, 93, 100, 108, 171) with `${PLANS.pro.maxFileLabel}`, `${PLANS.pro.maxStorageLabel}`, and `${PLANS.pro.maxDevices}`.

- [ ] **Step 4: Update `apps/web/src/components/mvp/WorkspaceModals.tsx` (`ProUpgradeModal`, lines 551–553)**

Replace hardcoded anchor copy with `PLANS.pro.*` values and include Desktop Save to Folder:
```tsx
{PLANS.pro.maxFileLabel} files, {PLANS.pro.maxStorageLabel} permanent vault, {PLANS.pro.maxDevices} devices, full Drop Links, 1-click HEIC → JPG, and desktop Save to Folder.
```

- [ ] **Step 5: Update `apps/web/src/components/DmFeedSection.tsx` for Free/Pro & Security copy parity**

1. Security card (`lines 488–491`): clarify `"Your files and notes only appear on the phone and computer you're signed into — unless you create an encrypted shared Drop Link."`
2. Free plan checklist (`lines 583–602`): add `"1 active 24h encrypted share link"` so visitors see the Free Drop Link taste.
3. Pro plan checklist (`lines 645–676`): update Drop Links bullet to `"Encrypted share links & albums with passcodes and burn caps"` and add `"Auto-save incoming drops straight to a PC folder"` (matching `FeatureVideosSection.tsx` right above it).

- [ ] **Step 6: Update `apps/web/src/app/privacy/page.tsx` and `apps/web/src/app/terms/page.tsx`**

1. Import `PLANS` from `@/lib/pricingplan` in both pages and replace hardcoded `3 days`, `250 MB`, `1 GB`, `2 paired devices` with `PLANS.free.*`.
2. Update `privacy/page.tsx` Section 1 & 2 to mention public Drop Links (`#key=` stays in the URL fragment), optional feedback attachments, and Sentry error reporting with key scrubbing.
3. Confirm with user before removing `draftBanner` if company legal entity details are still pending; otherwise keep `Last updated` current.

- [ ] **Step 7: Run tests and typecheck**

Run: `pnpm.cmd typecheck; pnpm.cmd test`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add apps/web/src/components/DmFeedSection.tsx apps/web/src/lib/mvp/upgrade-context.ts apps/web/src/lib/mvp/upgrade-context.test.ts apps/web/src/components/mvp/WorkspaceModals.tsx apps/web/src/app/privacy/page.tsx apps/web/src/app/terms/page.tsx
git commit -m "fix(copy): align landing, upgrade modal, and legal pages with PLANS and shipped Pro features"
```

---

### Task 3: Backend Range Parity, Cache-Control Parity, SQL Default & Drop/Darkroom Parity

**Files:**
- Create: `apps/web/src/lib/mvp/local-blob-response.ts`
- Create: `apps/web/src/lib/mvp/local-blob-response.test.ts`
- Create: `supabase/migrations/0017_align_free_storage_default.sql`
- Modify: `apps/web/src/lib/mvp/drop-public-service.ts:286-348`
- Modify: `apps/web/src/app/api/mvp/blobs/[key]/route.ts:73-113`
- Modify: `apps/web/src/lib/mvp/api-context.ts` (add `PRIVATE_NO_STORE_HEADERS` / `privateJson` helper)
- Modify: Authenticated API routes missing `Cache-Control: private, no-store`:
  - `apps/web/src/app/api/auth/session/route.ts`
  - `apps/web/src/app/api/billing/checkout/route.ts`
  - `apps/web/src/app/api/billing/portal/route.ts`
  - `apps/web/src/app/api/mvp/devices/route.ts`
  - `apps/web/src/app/api/mvp/items/route.ts`
  - `apps/web/src/app/api/mvp/pair/route.ts`
  - `apps/web/src/app/api/mvp/qr-login/route.ts`
  - `apps/web/src/app/api/mvp/qr-login/approve/route.ts`
  - `apps/web/src/app/api/mvp/device-approve/route.ts`
  - `apps/web/src/app/api/mvp/workspace/replace-device/route.ts`
  - `apps/web/src/app/api/mvp/feedback/route.ts`
  - `apps/web/src/app/api/mvp/upload-multipart/complete/route.ts`
  - `apps/web/src/app/api/mvp/upload-multipart/abort/route.ts`
- Modify: `apps/web/src/app/app/WorkspaceClient.tsx:2134-2140`
- Modify: `apps/web/src/app/drop/[token]/DropAlbumGallery.tsx:161-191`

**Interfaces:**
- Produces:
  - `serveLocalBlobResponse(req: Request, blobKey: string, extraHeaders?: Record<string, string>): Promise<NextResponse>` in `apps/web/src/lib/mvp/local-blob-response.ts`
  - `PRIVATE_NO_STORE_HEADERS` & `privateJson(data: unknown, status?: number, extraHeaders?: Record<string, string>): NextResponse` in `apps/web/src/lib/mvp/api-context.ts`

- [ ] **Step 1: Write failing tests in `apps/web/src/lib/mvp/local-blob-response.test.ts`**

Write tests covering:
1. Full `200` download with `Content-Disposition: attachment`, `Accept-Ranges: bytes`, `X-Content-Type-Options: nosniff`, and merged `extraHeaders`.
2. Valid `Range: bytes=0-3` returning `206`, exact `Content-Range`, `Content-Length`.
3. Invalid/reversed `Range: bytes=10-5` returning `416`.
4. Out-of-bounds `Range: bytes=9999-` returning `416` with `Content-Range: bytes */<totalSize>`.
5. Missing blob returning `404`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test apps/web/src/lib/mvp/local-blob-response.test.ts`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `serveLocalBlobResponse` in `apps/web/src/lib/mvp/local-blob-response.ts` and wire both routes**

Implement strict Range parsing (`isSafeInteger`, `end < start`, `start >= range.totalSize` -> `416` with `Content-Range`), then replace the duplicated Range/full-read blocks in `apps/web/src/lib/mvp/drop-public-service.ts:286-348` and `apps/web/src/app/api/mvp/blobs/[key]/route.ts:73-113`.

- [ ] **Step 4: Add `PRIVATE_NO_STORE_HEADERS` / `privateJson` to `api-context.ts` and apply to the 13 routes missing `Cache-Control: private, no-store`**

Ensure all authenticated/session/billing/device/item/upload routes emit `Cache-Control: private, no-store` on success and error responses.

- [ ] **Step 5: Fix Darkroom `onShare` Free-tier parity in `apps/web/src/app/app/WorkspaceClient.tsx:2134-2140`**

Remove the stale `if (workspace?.plan !== 'pro') { setPreviewItem(null); setPreviewText(null); }` guard so Free users can open `CreateDropLinkModal` from Darkroom without their preview unexpectedly closing. (If a Pro-only option is selected inside `CreateDropLinkModal`, `onRequirePro` closes the modal and opens `ProUpgradeModal`.)

- [ ] **Step 6: Add multi-chunk streaming download parity to `apps/web/src/app/drop/[token]/DropAlbumGallery.tsx:161-191`**

In `handleDownloadAlbumItem`, when `(entry.totalChunks ?? 1) > 1`, use `downloadV2Streamed` with `saveToDisk: true` + `registerDropDownloadStream` (matching `DropRecipientView.tsx`), falling back to in-memory `<a download>` only for single-chunk (`<= 16 MiB`) entries.

- [ ] **Step 7: Create `supabase/migrations/0017_align_free_storage_default.sql`**

```sql
-- Align workspaces.storage_limit_bytes default with Free plan cap (1 GiB)
ALTER TABLE public.workspaces
  ALTER COLUMN storage_limit_bytes SET DEFAULT 1073741824;
```

- [ ] **Step 8: Run full unit tests and typecheck**

Run: `pnpm.cmd typecheck; pnpm.cmd test`
Expected: PASS (all existing + new `local-blob-response.test.ts` tests green).

- [ ] **Step 9: Commit**

```bash
git add apps/web/src/lib/mvp/local-blob-response.ts apps/web/src/lib/mvp/local-blob-response.test.ts apps/web/src/lib/mvp/drop-public-service.ts apps/web/src/app/api/mvp/blobs/[key]/route.ts apps/web/src/lib/mvp/api-context.ts apps/web/src/app/api/ apps/web/src/app/app/WorkspaceClient.tsx apps/web/src/app/drop/[token]/DropAlbumGallery.tsx supabase/migrations/0017_align_free_storage_default.sql
git commit -m "fix(parity): unify local blob Range serving, no-store headers, album streaming, and Free SQL default"
```

---

### Task 4: Remove Dead Link-Preview Toggle Plumbing, Leftover v1 Artifacts & Unused Props

**Files:**
- Modify: `apps/web/src/lib/mvp/device-label.ts:30-46` & `apps/web/src/lib/mvp/device-label.test.ts`
- Modify: `apps/web/src/app/app/WorkspaceClient.tsx` (remove `const externalLinkPreviews = true;` and prop drilling)
- Modify: `apps/web/src/lib/mvp/workspace-client-store.tsx` (remove `externalLinkPreviews` from slice types)
- Modify: `apps/web/src/components/mvp/WorkspaceStream.tsx` (remove `externalLinkPreviews` prop/checks)
- Modify: `apps/web/src/components/mvp/WorkspaceCategoryView.tsx` (remove `externalLinkPreviews` prop/checks)
- Modify: `apps/web/src/components/mvp/WorkspacePreviewModal.tsx` (remove `externalLinkPreviews` prop/checks)
- Modify: `apps/web/src/lib/mvp/useWorkspacePreview.ts` (remove `externalLinkPreviews` param/dep)
- Modify: `apps/web/src/components/mvp/WorkspaceAccountMenu.tsx:36-50` (remove 8 unused props)
- Modify: `apps/web/src/lib/mvp/workspace-blobs.ts:37-50,265-290` & `apps/web/src/lib/mvp/workspace-blobs.test.ts` (drop unused `_cryptoKey` param from `fetchDecryptedPlainBlob` & `exportItemsToZip`)
- Modify: `apps/web/src/lib/mvp/useWorkspaceActions.ts` (update `exportItemsToZip` call)
- Modify: `apps/web/src/lib/mvp/drop-client.ts:34,103-115` & `apps/web/src/components/mvp/CreateDropLinkModal.tsx` (drop unused `cryptoKey` param from `createDropLinkForItem` and unused `ALBUM_UPLOAD_CONCURRENCY` if unreferenced)
- Modify: `apps/web/src/lib/mvp/drop-links-service.ts:114,397` (drop unused `dropBlobKey`)
- Modify: `apps/web/src/lib/mvp/crypto.ts:152-155` (update stale `5 MB chunks` comment to `16 MiB frames`)
- Modify: `apps/web/src/app/drop/[token]/DropAlbumGallery.tsx:380` (simplify `entry.formatVersion === 1 || entry.formatVersion === 2` → `entry.formatVersion === 2`)

**Interfaces:**
- Produces:
  - `fetchDecryptedPlainBlob(item: DecryptedFeedItem, hkdfKey: CryptoKey | null | undefined, options?: { resolveDownloadUrl?: (forceRefresh?: boolean) => Promise<string>; signal?: AbortSignal }): Promise<Blob | null>`
  - `exportItemsToZip(items: DecryptedFeedItem[], hkdfKey?: CryptoKey | null, options?: ExportZipOptions): Promise<{ ok: true } | { ok: false; error: string }>`
  - `createDropLinkForItem` without unused `cryptoKey` field.

- [ ] **Step 1: Remove dead `externalLinkPreviews` toggle plumbing across the 7 files**

Remove `getExternalLinkPreviewsEnabled` / `setExternalLinkPreviewsEnabled` from `device-label.ts` (and their tests from `device-label.test.ts`), remove the constant `externalLinkPreviews = true` prop chain across `WorkspaceClient`, `workspace-client-store`, `WorkspaceStream`, `WorkspaceCategoryView`, `WorkspacePreviewModal`, and `useWorkspacePreview` (link previews are always enabled as of `bc1c097`).

- [ ] **Step 2: Prune the 8 unused props from `WorkspaceAccountMenuProps` in `WorkspaceAccountMenu.tsx` and callers**

Remove `recoveryCopied`, `onCopyRecoveryLink`, `exportingZip`, `onExportZip`, `onOpenClearFeed`, `onOpenDeleteAccount`, `externalLinkPreviews`, `onToggleExternalLinkPreviews` from `WorkspaceAccountMenuProps` and `commonMenuProps` in `WorkspaceClient.tsx` (keeping `onCopyRecoveryLink` directly on `SettingsModal`).

- [ ] **Step 3: Clean leftover v1 parameters & comments**

1. Remove `_cryptoKey` from `fetchDecryptedPlainBlob` and `exportItemsToZip` in `workspace-blobs.ts`; update all callers (`useWorkspacePreview.ts`, `useWorkspaceActions.ts`, `workspace-blobs.test.ts`).
2. Remove unused `cryptoKey` parameter from `createDropLinkForItem` in `drop-client.ts` and update `CreateDropLinkModal.tsx` and `drop-client.test.ts`.
3. Remove unused `dropBlobKey?: unknown` from `drop-links-service.ts`, fix stale `5 MB` comment in `crypto.ts`, and simplify `DropAlbumGallery.tsx:380`.

- [ ] **Step 4: Run typecheck and unit tests**

Run: `pnpm.cmd typecheck; pnpm.cmd test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "refactor(cleanup): remove dead link-preview toggle plumbing, unused menu props, and v1 leftovers"
```

---

### Task 5: Consolidate Duplicated Client Validation & Download Helpers

**Files:**
- Create: `apps/web/src/lib/auth-validation.ts`
- Create: `apps/web/src/lib/auth-validation.test.ts`
- Create: `apps/web/src/lib/mvp/download-blob.ts`
- Modify: `apps/web/src/app/login/page.tsx`
- Modify: `apps/web/src/app/reset-password/page.tsx:43-56`
- Modify: `apps/web/src/components/mvp/WorkspaceModals.tsx` (`SettingsModal` password change handler)
- Modify: `apps/web/src/app/drop/[token]/drop-recipient-utils.ts:69-79`
- Modify: `apps/web/src/lib/mvp/workspace-blobs.ts:377-385`
- Modify: `apps/web/src/lib/mvp/useWorkspaceActions.ts` (replace inline `<a download>` triggers)

**Interfaces:**
- Produces:
  - `validatePasswordStrength(password: string): string | null` in `apps/web/src/lib/auth-validation.ts`
  - `triggerBlobDownload(blob: Blob, fileName: string): void` in `apps/web/src/lib/mvp/download-blob.ts`

- [ ] **Step 1: Write failing unit tests in `apps/web/src/lib/auth-validation.test.ts`**

Test `validatePasswordStrength`:
- rejects `< 8` chars with `'Password must be at least 8 characters.'`
- rejects missing uppercase, lowercase, digit, or symbol with `'Include uppercase, lowercase, a number, and a symbol.'`
- returns `null` for valid strong passwords (e.g. `'Lyga2026!'`).

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test apps/web/src/lib/auth-validation.test.ts`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `validatePasswordStrength` and wire into `/login`, `/reset-password`, and `SettingsModal`**

Replace the 3 copy-pasted regex blocks with `validatePasswordStrength(password)`.

- [ ] **Step 4: Extract `triggerBlobDownload(blob, fileName)` into `apps/web/src/lib/mvp/download-blob.ts` and reuse in `drop-recipient-utils.ts`, `workspace-blobs.ts`, and `useWorkspaceActions.ts`**

Re-export `triggerBlobDownload` from `drop-recipient-utils.ts` if convenient, or import directly from `@/lib/mvp/download-blob`.

- [ ] **Step 5: Run typecheck and unit tests**

Run: `pnpm.cmd typecheck; pnpm.cmd test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/lib/auth-validation.ts apps/web/src/lib/auth-validation.test.ts apps/web/src/lib/mvp/download-blob.ts apps/web/src/app/login/page.tsx apps/web/src/app/reset-password/page.tsx apps/web/src/components/mvp/WorkspaceModals.tsx apps/web/src/app/drop/[token]/drop-recipient-utils.ts apps/web/src/lib/mvp/workspace-blobs.ts apps/web/src/lib/mvp/useWorkspaceActions.ts
git commit -m "refactor(client): unify password strength validation and blob download trigger helpers"
```

---

### Task 6: Prune 102 Dead CSS Classes & Guard Remaining `:hover` Rules

**Files:**
- Modify: `apps/web/src/app/app/Workspace.module.css`
- Modify: `apps/web/src/app/login/Login.module.css`
- Modify: `apps/web/src/app/LegalPage.module.css`
- Modify: `apps/web/src/app/NotFound.module.css`

**Interfaces:**
- Produces: Leaner CSS bundles with 0 unused classes in `Workspace.module.css`, 0 unguarded `:hover` rules across all CSS Modules, and consolidated `@media` overrides for multi-defined classes (`.mobilePairBtn`, `.mobilePairCornerCopyBtn`, `.appShell`, `.chatHeader`, `.filterBtn`, `.sendBtn`).

- [ ] **Step 1: Double-check the 102 unused classes in `Workspace.module.css` against all `.ts`/`.tsx` files**

Verify zero references (including string literals and dynamic keys) for the dead classes (`accountDangerLabel`, `accountPopBtnMultiline`, `attachMenu`, `connectedDev*`, `darkroomActionBtn`, `darkroomPdfFrame`, `darkroomThumbBtn`, `device*`, `folderCard`, `folderIconBadge`, `folderPathPill`, `folderPick*`, `folderPill`, `mobileCleanupToggle`, `mobilePairActionBar`, `mobilePairLinkQuickBtn`, `mobilePairPrimaryBtn`, `mobileSafety*`, `mobileVault*`, `mobileWsE2eeLine`, `modalTextarea`, `msgTimestamp`, `proFeatureList`, `qr*`, `railSection*`, `railUpgrade*`, `removeDevBtn`, `saveBtnIn`, `storage*`, `streamWrap`, `syncStatus*`, `thisDeviceBadge`, `vault*`).

- [ ] **Step 2: Remove the verified dead CSS rules and empty `@media` wrappers from `Workspace.module.css`**

Delete dead blocks carefully without disturbing active classes that share a comma-separated selector list (strip only the dead selector from shared lists).

- [ ] **Step 3: Wrap all 20 unguarded `:hover` rules in `@media (hover: hover) and (pointer: fine)`**

Fix the 15 rules in `Workspace.module.css`, 2 in `Login.module.css`, 2 in `LegalPage.module.css`, and 1 in `NotFound.module.css`.

- [ ] **Step 4: Consolidate duplicate scattered `@media` blocks for `.mobilePairBtn`, `.mobilePairCornerCopyBtn`, `.appShell`, `.chatHeader`, `.filterBtn`, and `.sendBtn`**

Keep overrides colocated near their base class per `AGENTS.local.md`.

- [ ] **Step 5: Verify build & responsive Playwright tests**

Run: `pnpm.cmd build; pnpm.cmd --filter @lyga/web exec playwright test e2e/responsive.spec.ts`
Expected: Build succeeds with smaller CSS chunk; desktop + `390×844` mobile responsive tests pass.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/app/app/Workspace.module.css apps/web/src/app/login/Login.module.css apps/web/src/app/LegalPage.module.css apps/web/src/app/NotFound.module.css
git commit -m "refactor(css): prune 102 dead Workspace classes and guard remaining :hover rules"
```

---

### Task 7: Simplify `WorkspaceClient.tsx` & Sync Project Documentation

**Files:**
- Create: `apps/web/src/lib/mvp/useWorkspaceDropLinks.ts`
- Create: `apps/web/src/components/mvp/WorkspaceModalsHost.tsx`
- Modify: `apps/web/src/app/app/WorkspaceClient.tsx`
- Modify: `AGENTS.md`, `development.md`, `PRODUCT.md`, `.agents/product-marketing.md`, `.agents/qa-matrix.md`
- Modify: `docs/01-problem-and-validation.md`, `docs/02-core-loop-and-mvp-scope.md`, `docs/03-validation-page-and-theme.md`, `docs/04-core-mvp-design.md` (add concise `Historical Pre-Build Spec` header note so stale `500 MB`/`2 GB`/`7-day` figures aren't mistaken for current limits)

**Interfaces:**
- Produces:
  - `useWorkspaceDropLinks({ workspace, items, setSelectedIds, notifyPeers, openProUpgrade, setInfoMsg, setErrorMsg })` encapsulating Drop Link list loading, share modal targets (`shareItemTarget`, `shareAlbumTarget`), `handleShareItem`, `handleShareAlbum`, `handleRevokeDropLink`, and `activeDropLinkItemIds`.
  - `<WorkspaceModalsHost ... />` hosting all conditionally mounted dynamic modals (`SettingsModal`, `FeedbackModal`, `ClearFeedModal`, `ExportZipModal`, `DeleteAccountModal`, `ProUpgradeModal`, `CreateDropLinkModal`, `WorkspacePreviewModal`, `EditItemModal`).

- [ ] **Step 1: Extract `useWorkspaceDropLinks.ts` from `WorkspaceClient.tsx`**

Move Drop Link state, fetch, revoke, copy-link, and share-modal orchestration out of `WorkspaceClient.tsx` into `useWorkspaceDropLinks.ts` with a small, clean return surface.

- [ ] **Step 2: Extract `WorkspaceModalsHost.tsx` from `WorkspaceClient.tsx`**

Move the dynamic modal imports and modal JSX block (`WorkspaceClient.tsx` lines ~81–116 and ~1963–2152) into `WorkspaceModalsHost.tsx`.

- [ ] **Step 3: Sync project docs to match canonical code truth**

1. `AGENTS.md`: `5 MB` → `16 MiB` multipart E2EE uploads; migrations `0002`–`0013` → `0001`–`0017`.
2. `development.md`: `5 MB` → `16 MiB` multipart; add `0016_feedback_attachments.sql` & `0017_align_free_storage_default.sql`; record this cleanup pass in Changelog.
3. `PRODUCT.md`: fix `(no 7-day expiry)` → `(no 3-day expiry)`, add Free 1 active 24h Drop Link taste, Drop Links v2 (albums/passcodes/burn caps), and Desktop Save to Folder.
4. `.agents/product-marketing.md` & `.agents/qa-matrix.md`: update Free limits (`500 MB / 2 GB / 7-day` → `250 MB / 1 GB / 3-day`), remove obsolete `£79 Lifetime Deal`, add Free Drop Link taste & Desktop Save to Folder.
5. `docs/01`–`04`: add a 1-line `> Historical pre-build spec — see pricingplan.ts and development.md for current limits.` note at the top of each file.

- [ ] **Step 4: Run full verification suite**

Run: `pnpm.cmd typecheck; pnpm.cmd test; pnpm.cmd build; pnpm.cmd test:e2e`
Expected: All unit tests, typecheck, production build, and Playwright E2E specs pass with zero errors.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "refactor(workspace): extract useWorkspaceDropLinks and WorkspaceModalsHost, sync project docs"
```

---

## Optional Working-Tree Hygiene Check (Confirm Before Deleting)

During the audit, `git status` showed untracked local files on `pre-prod`:
- `.agents/skills/*` (17 Stitch/Tailwind/Shadcn/Remotion/React-Vite skills, several of which conflict with Lyga's Zero-Tailwind guardrail)
- `mockups/` (15 static HTML exploration mockups)
- `tools/demo-video/` (Remotion demo video capture project)
- `apps/web/.impeccable/` (audit/critique scratch logs)

Confirm with the user whether to `.gitignore` `mockups/` and `.impeccable/`, remove incompatible Tailwind/Stitch skills from `.agents/skills/`, and keep or commit `tools/demo-video/`.
