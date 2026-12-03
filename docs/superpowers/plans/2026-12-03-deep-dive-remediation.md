# Lyga Deep-Dive Remediation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Apply `tdd` during implementation and `verification-before-completion` before declaring any task or track done. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remediate all security/E2EE vulnerabilities, client bugs/race conditions, performance bottlenecks, UI/motion/a11y defects, and shallow-module architecture debt identified in the 2026-12-03 full-stack deep-dive audit.

**Architecture:** Five independent, shippable tracks (one feature branch / PR slice per track) ordered strictly by risk and dependency: Security & E2EE (P0) → Client Bugs & Races (P1) → Perf & Lean Cleanup (P2) → UI Craft, Motion & A11y (P3) → Deepening Architecture & Large-File Streaming (P4). Each track produces working, verified software on its own without blocking earlier security or reliability fixes on large refactors.

**Tech Stack:** Next.js 16.4.6 (App Router, Turbopack), React 19, TypeScript 7.0.2, Mantine UI 9.8.2 + CSS Modules (zero Tailwind CSS), Supabase (Postgres, Auth, Realtime Broadcast, RLS), Cloudflare R2 (presigned URLs + 16 MiB v2 multipart E2EE), Stripe, Sentry EU, PostHog, Node built-in test runner (`node --test`), Playwright E2E (`chromium` + `mobile-chromium`).

**Spec / Reference Docs:** `AGENTS.md`, `AGENTS.local.md`, `DESIGN.md`, `PRODUCT.md`, `development.md`, `.agents/qa-matrix.md`, `security_best_practices_report.md`.

---

## Global Constraints

- **Zero Tailwind CSS:** Use Mantine UI (`@mantine/core`, `@mantine/hooks`) and CSS Modules only.
- **E2EE Key Discipline:** Workspace Master Keys (`#wmk=`) and Drop Link keys (`#key=`, `#k=`) stay in URL `#` fragments and client storage (`IndexedDB`, or `sessionStorage` in shared-device mode)—never sent to the server or telemetry (Sentry / PostHog).
- **Single Source of Truth for Plan Limits:** `apps/web/src/lib/pricingplan.ts` is authoritative (Free: `£0/mo`, `250 MB`/file, `1 GB` active storage, `3-day` expiry, `2` devices; Pro: `£5/mo` Early Bird or `£45/year` (`£3.75/mo`, Save 25%), `5 GB`/file, `100 GB` persistent storage, never expires, `5` devices).
- **Responsive & Touch Guardrails:** Verify `375px`, `390–430px`, `768px`, and `1280px+`; use `var(--app-height, 100dvh)` (never `100vh`/`vh`); keep `16px` mobile inputs and `44×44px` mobile tap targets; place touch-only fallbacks under `@media (hover: none)` and hover styles under `@media (hover: hover) and (pointer: fine)`; colocate `@media` overrides near base classes in `Workspace.module.css`.
- **Windows PowerShell Commands:** Always run `pnpm.cmd test`, `pnpm.cmd typecheck`, `pnpm.cmd build`, `pnpm.cmd test:e2e`.
- **Git & Release Guardrail:** Never run `git push`, `gh pr create`, `git merge`, or `vercel --prod` without explicit user approval.

## Review Focus

1. **Revoked-device replay (`POST /api/mvp/pair`):** A previously paired, now-revoked device replays a saved `pair_code` plus another active device's `deviceId` (or empty slot) — must receive `401`/`403`/`404` and never mint a `lyga_ws` cookie for another session's device or reuse a rotated code.
2. **Quota & foreign `blobKey` abuse (`upload-url` / `upload-multipart/init` / `items`):** A Free-tier user requests `sizeBytes: 1`, uploads a >250 MB payload (or >10,000 parts, or another workspace's `blobKey`), and calls `POST /api/mvp/items` — must be rejected by R2 `ContentLength` and server `HeadObject`/ownership verification.
3. **Cross-user cookie divergence (`lyga_ws` = User A, `lyga_auth` = User B):** A user signs in via QR on a shared browser that holds User B's `lyga_auth` cookie and calls `DELETE /api/mvp/workspace` (or any workspace route) — must reject mismatched auth or clear stale `lyga_auth` on QR login and never delete User B's Supabase account.
4. **v2 Video Reopen & Offline/Background Sync Races:** Reopening a format-v2 video preview modal after closing it must register a live stream before mounting `<video>` (zero `404`); sending a text message offline must restore the draft and show an error; background 15s polling must never overwrite an optimistic send/edit made while the poll was in flight.
5. **Touch, Contrast & Reduced-Motion Invariants at `390×844`:** Zero sticky hover states on touch, `44×44px` hit areas on mobile chips/buttons/swipe tray, `dvh` sizing in preview modal, ≥4.5:1 contrast on muted labels/placeholders, and zero transform/slide motion under `prefers-reduced-motion: reduce`.

---

## Execution Order & Dependency Graph

| Order | Track | Scope | Why This Order | Skills to Apply |
| --- | --- | --- | --- | --- |
| **1** | **Track 1 (P0)** | Security, AuthZ, Quota & E2EE Telemetry Leaks | Closes exploitable auth bypass, cross-user account deletion, storage cost abuse, same-origin XSS, and `#wmk=` telemetry leaks immediately. | `tdd`, `verification-before-completion`, `principal-pr-review` |
| **2** | **Track 2 (P1)** | Client Bugs, Race Conditions & Safari/iOS Fixes | Eliminates data loss (drafts/optimistic items), broken v2 video replays, IDB leaks, and stuck auth/pairing spinners before touching structural code. | `tdd`, `systematic-debugging`, `qa` |
| **3** | **Track 3 (P2)** | Quick Performance, DB/Network & Lean Cleanup Wins | Deletes dead files/props (`ComparisonSection`, `events.ts`, unused memos) and fixes N+1 DB queries, key re-imports, and eager modals so later refactors touch only live code. | `tdd`, `codebase-design` (Deletion Test), `web-perf` |
| **4** | **Track 4 (P3)** | UI Craft, Emil Motion Polish, Tokens & WCAG AA A11y | Unifies Mineral Split-Rail tokens in `globals.css` / `DESIGN.md`, applies Emil's motion table (`--ease-out`, `:active`, hover gating, reduced motion), and resolves AA contrast & `44px` tap targets. | `emil-design-eng`, `impeccable`, `web-design-guidelines`, `a11y-debugging` |
| **5** | **Track 5 (P4)** | Deepening Architecture & Large-File Streaming | Extracts `WorkspaceRepository`/`BlobStorage` adapters and deepens `WorkspaceStore` on a clean, bug-free, test-pinned codebase; moves Safari v2 downloads & heavy crypto/ZIP work to SW/Workers. | `codebase-design` (Deepening + Seams), `tdd`, `qa`, `principal-pr-review` |

---

## Track 1 (P0): Security & E2EE Data-Leakage Hotfix

### Task 1.1: Pair-Code Rotation, Snapshot Scrubbing & Untrusted `deviceId` Removal

**Files:**
- Modify: `apps/web/src/lib/mvp/workspace-snapshot.ts:30-59`
- Modify: `apps/web/src/lib/mvp/workspace-store.ts:47-49,428-600,699-791,1021-1069`
- Modify: `apps/web/src/app/api/mvp/pair/route.ts:20-66`
- Modify: `apps/web/src/app/api/mvp/workspace/route.ts` (expose `pair_code` only if pairing UI needs it, or add dedicated pairing-token endpoint)
- Test: `apps/web/src/lib/mvp/mvp-store.test.ts`
- Test: `apps/web/e2e/auth-and-security.spec.ts`

**Interfaces:**
- Consumes: `resolveClientInstanceIds(req, cookieStore)` from `apps/web/src/lib/mvp/api-context.ts`
- Produces: `generatePairCode(): string` (≥128-bit `randomBytes(16).toString('base64url')`); `pairDeviceByCode(code, label, clientInstanceId)` (no arbitrary `body.deviceId` matching); `rotatePairCode` invoked on device removal/replacement.

- [ ] **Step 1: Write the failing test**

Add tests in `apps/web/src/lib/mvp/mvp-store.test.ts` verifying:
1. `removeWorkspaceDevice` and `replaceWorkspaceDeviceForUser` rotate `workspace.pair_code` so pairing with the old `pair_code` returns `{ ok: false, reason: 'invalid_code' }`.
2. `pairDeviceByCode` rejects matching an existing active device solely by an attacker-supplied `deviceId` when `clientInstanceId` does not match, and enforces `max_devices`.
3. `sanitizeWorkspace` omits `pair_code` by default (or exposes it only on explicit `includePairCode: true` for authenticated pairing UI).

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/mvp-store.test.ts`
Expected: FAIL on stale `pair_code` acceptance and `body.deviceId` hijack.

- [ ] **Step 3: Implement minimal fix**

1. In `workspace-store.ts`, update `generatePairCode` to `randomBytes(16).toString('base64url')`, rotate `pair_code` inside `removeWorkspaceDevice` and `replaceWorkspaceDeviceForUser`, and stop matching `findMatchingDevice` by unverified `existingDeviceId` during `pairDeviceByCode` (match only by `clientInstanceId` from the `HttpOnly` `lyga_client_id` cookie).
2. In `apps/web/src/app/api/mvp/pair/route.ts`, stop passing `body.deviceId` to `pairDeviceByCode`.
3. In `workspace-snapshot.ts`, strip `pair_code` from `sanitizeWorkspace` unless explicitly requested by an active paired session rendering the QR card.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/mvp-store.test.ts`
Expected: PASS. Add an E2E regression test in `apps/web/e2e/auth-and-security.spec.ts` covering revoked device replay against `POST /api/mvp/pair`.

- [ ] **Step 5: Commit**

`git commit -m "fix(security): rotate pair_code on revocation and reject untrusted deviceId in /api/mvp/pair"`

---

### Task 1.2: Enforce Storage Quotas, `ContentLength` & Workspace `blobKey` Ownership

**Files:**
- Modify: `apps/web/src/lib/mvp/blob-store.ts:68-79,174-180` (add `headBlobSize` helper + `ContentLength` on `PutObjectCommand` / `UploadPartCommand` + workspace prefix validation)
- Modify: `apps/web/src/app/api/mvp/upload-url/route.ts:25-37`
- Modify: `apps/web/src/app/api/mvp/items/route.ts:35-62`
- Modify: `apps/web/src/app/api/mvp/upload-multipart/init/route.ts:26-58`
- Test: `apps/web/src/lib/mvp/blob-store.test.ts`
- Test: `apps/web/e2e/api-routes.spec.ts`

**Interfaces:**
- Produces: `makeWorkspaceBlobKey(workspaceId: string): string` (`${workspaceId}_${randomUUID().replace(/-/g, '')}`), `assertBlobKeyOwnedByWorkspace(blobKey: string, workspaceId: string): boolean`, `getBlobByteLength(blobKey: string): Promise<number | null>`.

- [ ] **Step 1: Write the failing test**

Add tests in `apps/web/src/lib/mvp/blob-store.test.ts` and `apps/web/e2e/api-routes.spec.ts`:
1. `assertBlobKeyOwnedByWorkspace` rejects a `blobKey` from workspace B when called by workspace A.
2. `POST /api/mvp/items` rejects a `blobKey` whose actual stored byte size (`getBlobByteLength`) exceeds the plan's `maxFileBytes` or differs maliciously from reserved quota / `sizeBytes`.
3. `POST /api/mvp/upload-multipart/init` rejects `totalParts > Math.ceil(sizeBytes / MULTIPART_PART_PLAIN_BYTES) + 1` or `sizeBytes > maxFileBytes` *before* calling `createMultipartUpload`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/blob-store.test.ts`
Expected: FAIL because `assertBlobKeyOwnedByWorkspace` / `getBlobByteLength` do not exist yet.

- [ ] **Step 3: Implement minimal fix**

1. Prefix generated `blobKey`s with `${session.workspaceId}_` in `upload-url` and `upload-multipart/init`; validate `assertBlobKeyOwnedByWorkspace(blobKey, session.workspaceId)` in `POST /api/mvp/items`, `GET /api/mvp/download-url`, and `blobs/[key]/*`.
2. Pass `ContentLength` (declared plain size + encryption framing allowance) into `PutObjectCommand` in `blob-store.ts`.
3. In `POST /api/mvp/items`, call `getBlobByteLength(blobKey)` (`HeadObjectCommand` on R2 / `fs.stat` locally), verify `actualBytes <= maxFileBytes + maxOverhead` and sufficient remaining quota, and persist `actualBytes` instead of trusting client-reported `sizeBytes`.
4. In `upload-multipart/init/route.ts`, authorize and reserve quota (`reserveUploadQuota`) *before* `createMultipartUpload`, and enforce `totalParts <= Math.ceil(sizeBytes / MULTIPART_PART_PLAIN_BYTES) + 1`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/blob-store.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "fix(security): bind blobKeys to workspaceId and enforce server-side R2 size & multipart bounds"`

---

### Task 1.3: Stop `#wmk=` & Plaintext Feed Leaks to Sentry and PostHog

**Files:**
- Modify: `apps/web/src/lib/sentry-scrub.ts:1-60`
- Modify: `apps/web/src/instrumentation-client.ts:8-32`
- Modify: `apps/web/src/sentry.server.config.ts`
- Modify: `apps/web/src/sentry.edge.config.ts`
- Modify: `apps/web/src/app/pair/page.tsx:20-72`
- Modify: `apps/web/src/lib/analytics.ts:20-25`
- Test: `apps/web/src/lib/sentry-scrub.test.ts`

**Interfaces:**
- Produces: `scrubSentryEvent` scrubbing `event.transaction`, `event.contexts.trace`, `event.spans[].description`/`data`, and case-insensitive header keys (`cookie`, `authorization`, `set-cookie`).

- [ ] **Step 1: Write the failing test**

In `apps/web/src/lib/sentry-scrub.test.ts`, add cases where:
1. A Sentry transaction event contains `#wmk=secret` in `transaction`, `spans[0].description`, and `spans[0].data.url`.
2. `request.headers` uses capitalized `Cookie`, `Authorization`, and `Set-Cookie`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/sentry-scrub.test.ts`
Expected: FAIL (spans/transaction and capitalized headers remain unredacted).

- [ ] **Step 3: Implement minimal fix**

1. Update `scrubSentryEvent` in `sentry-scrub.ts` to redact `transaction`, `spans`, and delete `cookie`/`authorization`/`set-cookie` case-insensitively.
2. Add `beforeSendTransaction: (event) => scrubSentryEvent(event)` in `instrumentation-client.ts`, `sentry.server.config.ts`, and `sentry.edge.config.ts`.
3. In `apps/web/src/app/pair/page.tsx`, immediately run `window.history.replaceState(null, '', '/pair')` right after extracting `code` and `wmk` from `window.location`.
4. In `apps/web/src/lib/analytics.ts`, set `autocapture: false`, `capture_pageleave: false`, `disable_session_recording: true`, and `sanitize_properties` stripping `#...` URL fragments.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/sentry-scrub.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "fix(security): scrub Sentry transactions, clear #wmk from /pair URL, and disable PostHog autocapture"`

---

### Task 1.4: Enforce `lyga_auth` vs `lyga_ws` Ownership Cross-Check

**Files:**
- Modify: `apps/web/src/lib/mvp/api-context.ts:125-142`
- Modify: `apps/web/src/app/api/mvp/qr-login/route.ts:78-91`
- Modify: `apps/web/src/lib/mvp/workspace-store.ts:1145-1168`
- Modify: `apps/web/src/app/api/mvp/workspace/route.ts:113-135`
- Test: `apps/web/src/lib/mvp/api-context.test.ts`
- Test: `apps/web/src/lib/mvp/mvp-store.test.ts`

- [ ] **Step 1: Write the failing test**

Add tests verifying:
1. `withWorkspaceSession` returns `401`/`403` when `lyga_auth` resolves to `userB` while `lyga_ws` belongs to `userA` (`state.workspace.user_id !== auth.userId`).
2. `deleteWorkspaceAndAccount` refuses to delete a Supabase user if `userId !== state.workspace.user_id`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/api-context.test.ts src/lib/mvp/mvp-store.test.ts`
Expected: FAIL because `withWorkspaceSession` does not cross-check `auth.userId` and `deleteWorkspaceAndAccount` uses `userId || state.workspace.user_id`.

- [ ] **Step 3: Implement minimal fix**

1. In `withWorkspaceSession` (`api-context.ts`), validate `lyga_auth` alongside `lyga_ws`; if `auth && state.workspace.user_id && state.workspace.user_id !== auth.userId`, reject with `401` (`session_mismatch`).
2. In `qr-login/route.ts`, delete `AUTH_COOKIE_NAME` if `auth` exists and `auth.userId !== paired.workspace.user_id` (matching `pair/route.ts`).
3. In `deleteWorkspaceAndAccount` (`workspace-store.ts`), reject if `userId && state.workspace.user_id && userId !== state.workspace.user_id`, and only delete `state.workspace.user_id`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/api-context.test.ts src/lib/mvp/mvp-store.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "fix(security): enforce lyga_auth vs lyga_ws ownership check across workspace routes"`

---

### Task 1.5: Eliminate Same-Origin `blob:` XSS in Preview Modal & Service Worker

**Files:**
- Modify: `apps/web/src/lib/mvp/feed-selectors.ts:36-54,123-131`
- Modify: `apps/web/src/lib/mvp/useWorkspacePreview.ts`
- Modify: `apps/web/src/components/mvp/WorkspacePreviewModal.tsx:66,138-142,197-200`
- Modify: `apps/web/public/sw-preview.js:57,239-248`
- Test: `apps/web/src/lib/mvp/feed-selectors.test.ts`

- [ ] **Step 1: Write the failing test**

In `apps/web/src/lib/mvp/feed-selectors.test.ts`, test a helper `sanitizePreviewBlobMime(pKind, rawMime)` and `isSafeExternalOpenMime(mime)` proving:
- `text/html`, `image/svg+xml`, `application/xhtml+xml`, `text/xml` return `false` for `isSafeExternalOpenMime`.
- `pKind === 'text'` forces `'text/plain'`; `pKind === 'pdf'` forces `'application/pdf'`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/feed-selectors.test.ts`
Expected: FAIL (`sanitizePreviewBlobMime` / `isSafeExternalOpenMime` undefined).

- [ ] **Step 3: Implement minimal fix**

1. Add `sanitizePreviewBlobMime` and `isSafeExternalOpenMime` in `feed-selectors.ts`.
2. Use `sanitizePreviewBlobMime` when creating preview `Blob`s in `useWorkspacePreview.ts`; hide `openHref` in `WorkspacePreviewModal.tsx` when `!isSafeExternalOpenMime(mime)` and add `sandbox=""` (or strict PDF MIME + `sandbox="allow-same-origin"`) on the PDF `<iframe>` (note: verify PDF rendering in Chromium — if `sandbox` breaks built-in PDF viewer, disallow non-`application/pdf` `meta.mimeType` and enforce `application/pdf` on the Blob).
3. In `apps/web/public/sw-preview.js`, validate `stream.mimeType` against `/^video\/[a-z0-9.+-]+$/i` (fallback `'video/mp4'`) and add `'X-Content-Type-Options': 'nosniff'` to 206 responses.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/feed-selectors.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "fix(security): sanitize preview blob MIME types and lock down sw-preview headers"`

---

### Task 1.6: Medium & Low Security Hardening (Shared-Device Cleanup, Stripe, Rate Limiting, AAD & Feedback)

**Files:**
- Modify: `apps/web/src/lib/mvp/client-auth.ts:13-25`
- Modify: `apps/web/src/app/app/WorkspaceClient.tsx:808-818`
- Modify: `apps/web/src/app/api/billing/webhook/route.ts:69-107`
- Modify: `apps/web/src/app/api/mvp/feedback/route.ts:17-22`
- Modify: `apps/web/src/lib/mvp/api-context.ts:144-162`
- Modify: `apps/web/src/app/api/mvp/qr-login/route.ts:33-41`
- Modify: `apps/web/src/lib/mvp/qr-crypto.ts:39-63`
- Modify: `apps/web/src/lib/mvp/crypto.ts:79-178`
- Modify: `apps/web/src/lib/mvp/feed-selectors.ts:154-167`
- Test: `apps/web/src/lib/mvp/client-auth.test.ts`, `qr-crypto.test.ts`, `crypto.test.ts`, `api-context.test.ts`

- [ ] **Step 1: Write failing tests**

1. `client-auth.test.ts`: `handleWorkspaceUnauthorized` invokes key/SW cleanup when called in shared-device mode.
2. `qr-crypto.test.ts`: `decryptWmkFromQr` with mismatched `challengeId` AAD fails.
3. `crypto.test.ts`: `encryptString(..., aad)` / `decryptString(..., aad)` rejects ciphertext swapped from another `aad` while still decoding legacy un-AAD'd v1 strings.
4. `api-context.test.ts`: `checkRateLimit` evicts expired buckets so `rateLimitStore` stays bounded.

- [ ] **Step 2: Run tests to verify failure**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/client-auth.test.ts src/lib/mvp/qr-crypto.test.ts src/lib/mvp/crypto.test.ts src/lib/mvp/api-context.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement minimal fixes**

1. `client-auth.ts` & `WorkspaceClient.tsx`: clear SW video streams (`clearVideoStreams()`), clear `lyga_e2ee_key:*` from `sessionStorage` (and IndexedDB in shared mode), and clear `lyga_last_device_id`, `lyga_browser_id`, `lyga:pinned:*` when `isSharedDeviceMode()`.
2. `billing/webhook/route.ts`: require `invoice.subscription` matching an active Pro subscription on `invoice.paid`, and match `sub.id === workspace.stripe_subscription_id` on `customer.subscription.deleted`.
3. `feedback/route.ts`: call `getWorkspaceState` (or `withWorkspaceSession`) to reject revoked `lyga_ws` sessions and apply `checkRateLimit`.
4. `api-context.ts` & `qr-login/route.ts`: prune expired entries in `checkRateLimit` and rate-limit `GET /api/mvp/qr-login` (also document Vercel WAF/Upstash rule in `development.md`).
5. `qr-crypto.ts` & `crypto.ts`: bind `challengeId` as AES-GCM AAD in QR key wrap/unwrap, add versioned `v2:` string envelope with `workspaceId:itemId:field` AAD (falling back to legacy un-AAD'd strings on read), and route all new file uploads ≥1 byte through format-v2 framing or add chunk-index AAD.
6. `feed-selectors.ts`: replace automatic external `google.com/s2/favicons` / `i.ytimg.com` requests with local link icons (or gate behind an explicit opt-in toggle).

- [ ] **Step 4: Run full Track 1 verification**

Run: `pnpm.cmd typecheck; pnpm.cmd test`
Expected: PASS (0 failures).

- [ ] **Step 5: Commit**

`git commit -m "fix(security): harden shared-device cleanup, Stripe webhook guards, AAD binding, and rate limits"`

---

## Track 2 (P1): Client Bugs, Race Conditions & Safari/iOS Fixes

### Task 2.1: Fix v2 Video Reopen `404`, Preview Switch Races & `sw-preview.js` Streaming

**Files:**
- Modify: `apps/web/src/lib/mvp/useWorkspacePreview.ts:109-225`
- Modify: `apps/web/src/components/mvp/WorkspacePreviewModal.tsx:57,68-83,118,136`
- Modify: `apps/web/public/sw-preview.js:11,77-82,208-248`

**Interfaces:**
- Produces: `previewSeqRef` guard in `handlePreview`, clean removal of `previewUrlsRef.current[prevId]` + `previewUrls` state when unregistering SW streams, single guarded `keydown` handler in `WorkspacePreviewModal.tsx`.

- [ ] **Step 1: Write the failing test / reproduction check**

Add a unit test (or extend `range-stream.test.ts` / `e2e/workspace.spec.ts`) covering SW Range clamping (non-Range returns `200`, oversized explicit range clamped to 4–8 MiB, zero-byte slice guard).

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/range-stream.test.ts`
Expected: FAIL on new SW range clamping helper assertions.

- [ ] **Step 3: Implement minimal fix**

1. In `useWorkspacePreview.ts`:
   - On unregistering `/sw-preview/` stream, delete `previewUrlsRef.current[prevId]` and remove `prevId` from `previewUrls` state so reopening waits for `registerVideoStream` instead of mounting `<video>` against a dead URL.
   - Add monotonic `previewSeqRef` in `handlePreview`; abort stale updates (and unregister just-registered SW streams) if another item or close happened mid-await.
   - Fix unmount cleanup (`L109-119`) to read `previewUrlsRef.current` inside the cleanup function rather than capturing the initial object.
   - Remove the duplicate `ArrowLeft`/`ArrowRight` `keydown` listener (`L217-225`) — keep only the guarded listener in `WorkspacePreviewModal.tsx`.
2. In `WorkspacePreviewModal.tsx`: render loading spinner whenever `previewLoading` is true for SW video streams before mounting `<video>`, and add `<video onError>` recovery to re-register if the idle SW was terminated.
3. In `sw-preview.js`: clamp `range.end` to an 8 MiB max window, return `200` (or bounded response) when no `Range` header is sent, and guard `offset === 0` before constructing `Content-Range`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/range-stream.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "fix(preview): fix v2 video reopen 404, preview race conditions, and SW Range clamping"`

---

### Task 2.2: Fix Composer Error Handling, Concurrent Send Lock & Sync Overwrite Race

**Files:**
- Modify: `apps/web/src/lib/mvp/useWorkspaceComposerActions.ts:72-362`
- Modify: `apps/web/src/lib/mvp/useWorkspaceSync.ts:132-258`
- Modify: `apps/web/src/lib/mvp/workspace-sync-policy.ts`
- Test: `apps/web/src/lib/mvp/workspace-sync-policy.test.ts`

- [ ] **Step 1: Write the failing test**

In `workspace-sync-policy.test.ts`, add tests for a pure `shouldCommitBackgroundSync({ syncStartedEpoch, currentMutationEpoch })` helper verifying that a background poll started at epoch 1 is discarded/re-queued if a local send/edit bumped `mutationEpoch` to 2 while the poll was in flight.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/workspace-sync-policy.test.ts`
Expected: FAIL (`shouldCommitBackgroundSync` undefined).

- [ ] **Step 3: Implement minimal fix**

1. In `useWorkspaceComposerActions.ts`:
   - Add `catch` block to `handleSendText` restoring `setDraft(text)` and setting `setErrorMsg('Unable to send message. Check your connection and try again.')`.
   - Guard `handleSendText` against double-Enter/concurrent submission with a dedicated `sendingTextRef` lock separate from file upload state (`sending` / `uploading`).
   - Add `catch` block to `handleSendFiles` setting `setErrorMsg`, and ensure `if (uploadedAny)` still syncs partial multi-file batches.
2. In `useWorkspaceSync.ts` & `workspace-sync-policy.ts`: track a monotonic `mutationEpochRef` incremented on every local optimistic send/edit/delete; if `mutationEpochRef.current !== syncStartedEpoch` when a background `loadWorkspace` resolves, skip overwriting `items` (and schedule a clean re-sync).

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/workspace-sync-policy.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "fix(workspace): prevent draft loss on send error and guard background sync against optimistic overwrites"`

---

### Task 2.3: Fix Multipart Upload/Download Reliability & IDB Handle Leak

**Files:**
- Modify: `apps/web/src/lib/mvp/multipart-client.ts:34-96,287-369,455-548`
- Test: `apps/web/src/lib/mvp/blob-store.test.ts` (or new `multipart-client.test.ts`)

- [ ] **Step 1: Write the failing test**

Write unit tests covering:
- `getPartUrl` returning `null` on transient `fetch` rejection so `runWorker`'s 4-attempt backoff loop retries instead of rejecting immediately.
- `downloadV2Streamed` refreshing presigned URL on `401`/`403` and invoking `pickSaveHandle()` before network fetches.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/multipart-client.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement minimal fix**

1. Wrap `fetch` in `getPartUrl` inside `try/catch` returning `null` on network errors.
2. Close `IDBDatabase` handles in `tx.oncomplete`/`tx.onerror`/`tx.onabort` (or cache one shared `IDBDatabase` promise) in `openResumeDb()`.
3. In Wake Lock handling (`L287-308, L455-462`), attach a `'release'` listener to null `wakeLock` so tab switches re-acquire properly, and track `finished` so late resolutions immediately release.
4. In `downloadV2Streamed` (`L477-548`), invoke `showSaveFilePicker` immediately at user click *before* `/api/mvp/download-url` and `deriveFileKey`, and add presigned URL refresh + per-chunk retry on `401`/`403`/transient errors.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/multipart-client.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "fix(multipart): retry part-signing blips, close IDB handles, and refresh expired v2 download URLs"`

---

### Task 2.4: Fix Auth, Pairing, QR Scanner & Password Sync Edge Cases

**Files:**
- Modify: `apps/web/src/app/pair/page.tsx:20-74`
- Modify: `apps/web/src/app/qr-approve/page.tsx:41-74`
- Modify: `apps/web/src/app/app/WorkspaceKeyBanners.tsx:21-38,89-130,204,500`
- Modify: `apps/web/src/app/app/WorkspaceClient.tsx:1150`
- Modify: `apps/web/src/lib/mvp/use-qr-login.ts:24-48,94-112`
- Modify: `apps/web/src/app/reset-password/page.tsx:74-90`
- Modify: `apps/web/src/app/login/MobileQrScannerModal.tsx:73-98,118-128,160-170`
- Test: `apps/web/e2e/multi-device-qr.spec.ts`

- [ ] **Step 1: Write the failing test / verification cases**

Add assertions in `apps/web/e2e/multi-device-qr.spec.ts` (or unit tests) verifying `/pair?code=VALID#wmk=corrupted` transitions to error state without saving the corrupted key to IndexedDB.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm.cmd --filter @lyga/web exec playwright test e2e/multi-device-qr.spec.ts`
Expected: FAIL on corrupted `#wmk=` test case.

- [ ] **Step 3: Implement minimal fix**

1. `pair/page.tsx`: validate `await importWorkspaceKey(wmk)` *before* `saveWorkspaceKey`, and wrap `runPair()` in `try/catch` setting `status = 'error'`.
2. `qr-approve/page.tsx`: wrap `load()` in `try/catch` setting `status = 'error'` with retry button.
3. `WorkspaceKeyBanners.tsx` & `WorkspaceClient.tsx`: fail closed in `verifyAndWrapWithAccountPassword` when `userData.user?.email` is missing (require password verification or prompt re-auth), store `onUnlocked` in a ref so the 2s approval poll never resets on parent re-renders, and add an `inFlight` guard.
4. `use-qr-login.ts`: store `qrKey` inside the `qrChallenge` state object (`{ id, secret, qrKey }`) so old polls never read a newly rotated ref, and check `if (!active) return;` before `onApprovedRef.current()`.
5. `reset-password/page.tsx`: check `putRes.ok`, surface `reWrapNote` on failure, and clear the redirect timeout on unmount.
6. `MobileQrScannerModal.tsx`: fall back to `jsqr` if `detector.detect(video)` throws, and close `ImageBitmap` inside `try/finally`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm.cmd --filter @lyga/web exec playwright test e2e/multi-device-qr.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "fix(auth): harden /pair validation, approval polling stability, QR scanner fallback, and reset-password"`

---

### Task 2.5: Fix Client Lifecycle Leaks, Undo-Delete Races & Safari Clipboard/ZIP Quirks

**Files:**
- Modify: `apps/web/src/lib/mvp/useWorkspaceActions.ts:191-216,235-238,309-392,430-559`
- Modify: `apps/web/src/lib/mvp/workspace-blobs.ts:96-105`
- Modify: `apps/web/src/app/app/WorkspaceClient.tsx:287-304,1093-1135`

- [ ] **Step 1: Write failing check / review unit hooks**

Ensure `handleRemoveDevice` and `handleSaveEdit` error paths are covered cleanly in `apps/web/e2e/workspace.spec.ts` (mocked 500 on `DELETE /api/mvp/devices` rolls back device list + shows toast).

- [ ] **Step 2: Run E2E test to verify it fails**

Run: `pnpm.cmd --filter @lyga/web exec playwright test e2e/workspace.spec.ts`
Expected: FAIL on device-remove error rollback test.

- [ ] **Step 3: Implement minimal fix**

1. `useWorkspaceActions.ts`:
   - Prune `decryptedCacheRef.current` and revoke `blob:` URLs on `handleBulkDelete`, `handleClearFeed`, key reset, and remote item deletions.
   - Clear `pendingDeleteRef.current` timer on unmount, sign-out, and `handleClearFeed`.
   - Add `try/catch` rollback + `setErrorMsg` to `handleRemoveDevice` and `handleSaveEdit`.
   - Fix Safari `handleCopyImage`: pass `Promise<Blob>` directly into `new ClipboardItem({ 'image/png': blobPromise })` synchronously on click.
   - Store feedback/copied timers in refs and clear on re-trigger/unmount.
2. `workspace-blobs.ts`: increase `URL.revokeObjectURL(url)` delay after ZIP download from `1000` ms to `30_000` ms.
3. `WorkspaceClient.tsx`: separate undo-delete toast state from `errorMsg` dismiss; track `prevNewestItemIdRef` so feed only auto-scrolls on newly arrived items (never on delete/expiry) and cancel nested RAFs on unmount.

- [ ] **Step 4: Run full Track 2 verification**

Run: `pnpm.cmd typecheck; pnpm.cmd test; pnpm.cmd test:e2e`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "fix(workspace): fix blob/cache leaks, pending-delete unmount race, Safari clipboard, and scroll jump"`

---

## Track 3 (P2): Quick Performance, DB/Network & Lean Cleanup Wins

### Task 3.1: Lean / YAGNI Dead-Code Deletion (Deletion Test)

**Files:**
- Delete: `apps/web/src/components/ComparisonSection.tsx`, `ComparisonSection.module.css`
- Delete: `apps/web/src/components/FaqSection.tsx`, `FaqSection.module.css`
- Delete: `apps/web/src/components/HeroFeedPreview.tsx`, `HeroFeedPreview.module.css`
- Delete: `apps/web/src/components/HighlightsSection.tsx`, `HighlightsSection.module.css`
- Delete: `apps/web/src/components/PricingSection.tsx`, `PricingSection.module.css`
- Delete: `apps/web/src/lib/mvp/events.ts`
- Modify: `apps/web/src/lib/mvp/workspace-store.ts`, `device-approve-store.ts` (remove 26 no-op `publishWorkspaceEvent` calls)
- Modify: `apps/web/src/components/mvp/WorkspaceStream.tsx:56,81`, `WorkspaceRailPanel.tsx:288-293`, `WorkspaceComposer.tsx:45`, `WorkspaceCategoryView.tsx:4`, `WorkspaceHeader.tsx:65-76`, `useWorkspaceComposerActions.ts:269-308`, `WorkspaceClient.tsx:799,1200,1230,1274-1276,1345`, `Workspace.module.css:318-320`

- [ ] **Step 1: Verify zero references before deleting**

Run: `rg -n "ComparisonSection|FaqSection|HeroFeedPreview|HighlightsSection|PricingSection|publishWorkspaceEvent|handlePasteFromClipboard" apps/web/src`
Expected: Only self-definitions, `events.ts` no-op calls, and dead `onPasteFromClipboard` prop.

- [ ] **Step 2: Delete dead files, dead props, and dead memos**

Remove the 10 unused landing files, `events.ts` + 26 call sites, unused `previewUrls`/`recentMedia`/`recentFiles`/`downloadingId`/`onPreview`/`onDownload`/`onPasteFromClipboard` props, unused `Drawer` import, shadowed `searchPlaceholder`, and duplicate `min-height: 1px` lines.

- [ ] **Step 3: Run verification**

Run: `pnpm.cmd typecheck; pnpm.cmd test; pnpm.cmd build`
Expected: PASS cleanly with smaller bundle/codebase.

- [ ] **Step 4: Commit**

`git commit -m "chore(lean): remove dead landing components, no-op events.ts, and unused workspace props"`

---

### Task 3.2: Single Source of Truth for Plan Limits & Pricing Copy

**Files:**
- Modify: `apps/web/src/lib/mvp/feed-selectors.ts:334-335` (`computeVaultBreakdown` accepts `maxStorageBytes`)
- Modify: `apps/web/src/components/mvp/WorkspaceModals.tsx:298,308`
- Modify: `apps/web/src/components/mvp/WorkspaceRailPanel.tsx:238,769`
- Modify: `apps/web/src/lib/mvp/useWorkspaceComposerActions.ts:160`
- Modify: `apps/web/src/app/app/WorkspaceClient.tsx:510`
- Modify: `apps/web/src/lib/mvp/api-context.ts:95`
- Modify: `apps/web/src/app/api/mvp/workspace/route.ts:74`
- Modify: `AGENTS.md`, `development.md` (reconcile Free limits to `250 MB / 1 GB / 3 days`)
- Test: `apps/web/src/lib/mvp/feed-selectors.test.ts`

- [ ] **Step 1: Write the failing test**

In `feed-selectors.test.ts`, test `computeVaultBreakdown(items, PLANS.pro.maxStorageBytes)` for a Pro workspace with 10 GB used → `mediaPct`/`filePct`/`notePct` sum relative to 100 GB, not 1 GB.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/feed-selectors.test.ts`
Expected: FAIL (10 GB / 1 GB = 1000%).

- [ ] **Step 3: Implement minimal fix**

Update `computeVaultBreakdown` to require/accept `maxStorageBytes`, replace all hardcoded Pro prices/limits with `PLANS.free` / `PLANS.pro` constants, consolidate `PlanName`/`PlanTier`, and align `AGENTS.md` & `development.md` Free-tier copy.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/feed-selectors.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "fix(pricing): drive vault breakdown and all Pro/Free copy from PLANS single source of truth"`

---

### Task 3.3: Database & R2 Efficiency (Eliminate N+1 Queries & Uncached Clients)

**Files:**
- Modify: `apps/web/src/lib/mvp/blob-store.ts:44-56` (module-cached `S3Client` + `deleteBlobsBatch` via `DeleteObjectsCommand`)
- Modify: `apps/web/src/lib/mvp/workspace-store.ts:623-627,850,942,981,1028,1080,1117,1150`
- Modify: `apps/web/src/app/api/mvp/items/route.ts` (batch `DELETE` supporting `{ ids: string[] }`)
- Modify: `apps/web/src/app/api/mvp/workspace/route.ts` (`?limit=&before=` cursor pagination + `ETag` / `If-None-Match` `304`)
- Modify: `apps/web/src/lib/mvp/useWorkspaceActions.ts:440` (use batch `DELETE /api/mvp/items`)
- Test: `apps/web/src/lib/mvp/mvp-store.test.ts`, `blob-store.test.ts`

- [ ] **Step 1: Write failing tests**

Add unit tests for `deleteBlobsBatch` (empty array, >1000 keys chunking, local FS batch delete), `removeFeedItemsBatch`, and targeted single-row mutation responses (without scanning all `feed_items`).

- [ ] **Step 2: Run tests to verify failure**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/mvp-store.test.ts src/lib/mvp/blob-store.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement minimal fix**

1. Cache `S3Client` at module scope in `blob-store.ts` and use `DeleteObjectsCommand` (1,000-key batches) in `clearWorkspaceFeed` / `deleteWorkspaceAndAccount`.
2. Replace `getWorkspaceState()` inside `addFeedItem`, `removeFeedItem`, `updateFeedItem`, `removeWorkspaceDevice`, and `renameWorkspaceDevice` with targeted row + `SUM(size_bytes)` queries.
3. Add batch `DELETE /api/mvp/items` and update `handleBulkDelete` to send 1 request instead of N.
4. Add `limit`/`before` cursor pagination and lightweight `ETag` (`304 Not Modified`) support to `GET /api/mvp/workspace`.

- [ ] **Step 4: Run tests to verify pass**

Run: `pnpm.cmd --filter @lyga/web exec node --test src/lib/mvp/mvp-store.test.ts src/lib/mvp/blob-store.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "perf(api): cache S3Client, batch deletes, add ETag/pagination, and drop full-feed reloads from mutations"`

---

### Task 3.4: Render, Crypto Copy, Bundle & Landing Loading Wins

**Files:**
- Modify: `apps/web/src/app/app/WorkspaceClient.tsx:47-70,1283-1345` (conditional mount for all 6 `next/dynamic` modals)
- Modify: `apps/web/src/lib/mvp/useWorkspaceSync.ts:108,204-258` (cache `CryptoKey`s by `wmk`, avoid redundant `{ ...cached, raw }` allocation)
- Modify: `apps/web/src/components/mvp/WorkspaceStream.tsx:176-177,393-447` (boolean `isCopied`/`isDownloading`, lazy `<Menu>`)
- Modify: `apps/web/src/components/mvp/WorkspaceCategoryView.tsx:409-784` (`Set` lookups, memoized rows, lazy `<Menu>`)
- Modify: `apps/web/src/lib/mvp/useWorkspacePreview.ts:93-107` (`IntersectionObserver` + concurrency cap of 3 for auto-thumbnails)
- Modify: `apps/web/src/lib/mvp/useWorkspaceComposerActions.ts:259-261` (prepend uploaded items directly)
- Modify: `apps/web/src/lib/mvp/crypto.ts:32-34,161-169,235-245` & `multipart-client.ts:148-149` (pass `Uint8Array` views directly to WebCrypto)
- Modify: `apps/web/src/app/layout.tsx:129-134` & `apps/web/next.config.ts:15-16` (`next/font/google`)
- Modify: `apps/web/src/app/page.tsx`, `LandingHeader.tsx`, `HeroSection.tsx`, `DmFeedSection.tsx`, `globals.css` (convert `/` to Server Component + client islands; remove Mantine `<Button>` from `/` so `@mantine/core/styles.css` can be scoped to app routes)

- [ ] **Step 1: Measure baseline build sizes**

Run: `pnpm.cmd build` and record First Load JS for `/` and `/app`.

- [ ] **Step 2: Apply render, crypto, font, and Server Component optimizations**

Implement the changes listed above across `WorkspaceClient.tsx`, `useWorkspaceSync.ts`, `WorkspaceStream.tsx`, `WorkspaceCategoryView.tsx`, `useWorkspacePreview.ts`, `useWorkspaceComposerActions.ts`, `crypto.ts`, `layout.tsx`, and `app/page.tsx`.

- [ ] **Step 3: Run full Track 3 verification & compare bundle**

Run: `pnpm.cmd typecheck; pnpm.cmd test; pnpm.cmd build; pnpm.cmd test:e2e`
Expected: PASS with reduced `/` First Load JS and faster `/app` interactions.

- [ ] **Step 4: Commit**

`git commit -m "perf(web): eliminate poll/keystroke re-renders, lazy-mount modals, switch to next/font, and SSR landing"`

---

## Track 4 (P3): UI Craft, Emil Motion Polish, Design Tokens & WCAG AA A11y

### Task 4.1: Unify Mineral Split-Rail Design Tokens & Reconcile `DESIGN.md`

**Files:**
- Modify: `apps/web/src/app/globals.css:3-32` (add canonical dark surface/border/text tokens + `--ease-out` / `--ease-drawer`)
- Modify: `apps/web/src/app/app/Workspace.module.css` (align `.attachPopover`, `.accountPopover`, `.floatingToastInfo`, `.emptyActionBtn:hover`, `.headerSearchBtn:hover`, `.previewMedia` from Abyssal Spruce to Mineral Split-Rail tokens; replace top repeated hexes with CSS vars)
- Modify: `apps/web/src/app/login/Login.module.css` (align `.scannerModalContent` / card palette consistently)
- Modify: `DESIGN.md` (document Mineral Split-Rail palette, `296px` rail, `14px` bubble radius, or match code decisions accurately)

- [ ] **Step 1: Update `globals.css` tokens & `DESIGN.md`**
- [ ] **Step 2: Replace mismatched Abyssal Spruce popovers/toasts in `Workspace.module.css` and `Login.module.css`**
- [ ] **Step 3: Verify visual parity & tests**

Run: `pnpm.cmd typecheck; pnpm.cmd build; pnpm.cmd test:e2e`
Expected: PASS.

- [ ] **Step 4: Commit**

`git commit -m "style(tokens): unify dark-surface design tokens and reconcile DESIGN.md"`

---

### Task 4.2: Emil Kowalski Motion Craft Pass

**Files:**
- Modify: `apps/web/src/app/app/Workspace.module.css`
- Modify: `apps/web/src/app/login/Login.module.css`
- Modify: `apps/web/src/components/LandingHeader.module.css`
- Modify: `apps/web/src/components/HeroSection.module.css`
- Modify: `apps/web/src/components/DmFeedSection.module.css`

- [ ] **Step 1: Apply all Emil Kowalski review fixes**
  1. Remove `headerSearchMorphIn` entry animation on `/` keyboard-triggered search (`Workspace.module.css:193-218`).
  2. Add `transform 150ms var(--ease-out)` + `:active:not(:disabled) { transform: scale(0.97); }` across interactive buttons in `Workspace.module.css`, `Login.module.css`, and `DmFeedSection.module.css`.
  3. Upgrade built-in `ease` / `ease-out` transform transitions to `var(--ease-out)` (`cubic-bezier(0.23, 1, 0.32, 1)`).
  4. Add `transform-origin: top right` (`.accountPopoverLeft { transform-origin: top left }`) + enter transition on `.accountPopover`, and replace keyframe animations on `.attachPopover` / `.floatingToast` with interruptible transitions (`@starting-style`).
  5. Replace `width` transitions on `.vaultSeg`, `.uploadStatusFill`, `.barFill` with GPU-composited `transform: scaleX(...)` (`transform-origin: left`), and reduce `vaultBarGrow` from `520ms` to `240ms`.
  6. Wrap all `:hover` rules across `Workspace.module.css` (63 rules), `Login.module.css`, `LandingHeader.module.css`, `HeroSection.module.css`, and `DmFeedSection.module.css` inside `@media (hover: hover) and (pointer: fine)`.
  7. Complete `@media (prefers-reduced-motion: reduce)` across all 5 CSS modules (covering `.attachSheet`, `.swipeForeground`, `.faqChevron`, `.sharedSwitchThumb`, and `:active` press scales).

- [ ] **Step 2: Run E2E responsive + visual verification**

Run: `pnpm.cmd build; pnpm.cmd test:e2e`
Expected: PASS.

- [ ] **Step 3: Commit**

`git commit -m "style(motion): apply Emil Kowalski motion, press states, touch hover-gating, and reduced-motion"`

---

### Task 4.3: WCAG AA Contrast, Focus Rings, Mobile Targets, `dvh` & UX Copy

**Files:**
- Modify: `apps/web/src/app/app/Workspace.module.css:186,255,336,549,607,1045-1048,4228-4252,4593-4630,5178-5241`
- Modify: `apps/web/src/app/login/Login.module.css:323,337,865-868,965-968`
- Modify: `apps/web/src/components/LandingHeader.module.css:41`
- Modify: `apps/web/src/components/DmFeedSection.module.css:976`
- Modify: `apps/web/src/components/mvp/WorkspaceStream.tsx:460-463`
- Modify: `apps/web/src/components/mvp/WorkspaceRailPanel.tsx:188,402,636,675`
- Modify: `apps/web/src/components/mvp/WorkspaceCategoryView.tsx:342-387,479-733`
- Modify: `apps/web/src/components/HeroSection.tsx:72`
- Test: `apps/web/e2e/responsive.spec.ts`, `landing.spec.ts`

- [ ] **Step 1: Write failing responsive/a11y assertions in `apps/web/e2e/responsive.spec.ts`**

Add assertions checking `>= 44px` height/width on mobile action chips/buttons at `390×844` and zero raw `100vh` overflow in preview modal.

- [ ] **Step 2: Run E2E test to verify failure**

Run: `pnpm.cmd --filter @lyga/web exec playwright test e2e/responsive.spec.ts --project=mobile-chromium`
Expected: FAIL on `< 44px` mobile targets.

- [ ] **Step 3: Implement minimal fixes**

1. Raise muted text/placeholder colors in `Workspace.module.css` and `Login.module.css` to meet WCAG AA `>= 4.5:1`.
2. Add `:focus-visible` outlines to all 9 missing controls in `Workspace.module.css`, 2 in `Login.module.css`, `.brand` in `LandingHeader.module.css`, `.siteFooterLink` in `DmFeedSection.module.css`, and `:focus-within` on `.headerSearchMorph`.
3. Use `inert={!isTrayVisible}` on `.swipeTray` (`WorkspaceStream.tsx`) and `aria-hidden="true"` on decorative Lucide icons.
4. Change `vh` → `dvh` in `.previewMedia`, `.previewVideo`, `.previewFrame`, `.previewCode` (`Workspace.module.css:4228-4252`).
5. Bump mobile tap targets to `>= 44×44px` (`.activeFilterChip`, `.commandControlBtn`, `.swipeTrayBtn`, `.mobileQrScanBtn`, `.scannerPhotoBtn`, and missing action buttons).
6. Fix stale Notes/Links empty-state copy (`WorkspaceCategoryView.tsx:383,387`) and hero auth copy (`HeroSection.tsx:72`).

- [ ] **Step 4: Run full Track 4 verification**

Run: `pnpm.cmd typecheck; pnpm.cmd test; pnpm.cmd build; pnpm.cmd test:e2e`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "fix(a11y): fix WCAG AA contrast, focus rings, 44px mobile tap targets, and dvh preview sizing"`

---

## Track 5 (P4): Deepening Architecture & Large-File Streaming (`codebase-design`)

### Task 5.1: Extract `WorkspaceRepository` & `BlobStorage` Seams

**Files:**
- Create: `apps/web/src/lib/mvp/adapters/supabase-workspace-adapter.ts`, `local-workspace-adapter.ts`, `r2-blob-adapter.ts`, `local-blob-adapter.ts`
- Modify: `apps/web/src/lib/mvp/workspace-store.ts` (thin domain policy module delegating persistence to `WorkspaceRepository`)
- Modify: `apps/web/src/lib/mvp/blob-store.ts` (thin module delegating storage to `BlobStorage`)
- Test: `apps/web/src/lib/mvp/mvp-store.test.ts`, `blob-store.test.ts`

- [ ] **Step 1: Define `WorkspaceRepository` & `BlobStorage` interfaces**

Keep all domain invariants (quota checks, expiry calculation, label deduplication, color slot selection, key validation) in one place above the seam while adapters handle pure Postgres/JSON or R2/FS I/O.

- [ ] **Step 2: Swap local & Supabase/R2 branches behind adapters one group at a time, running unit tests after each**

Run: `pnpm.cmd test`
Expected: All existing store & blob tests PASS unchanged across the seam.

- [ ] **Step 3: Commit**

`git commit -m "refactor(mvp): extract WorkspaceRepository and BlobStorage adapters behind deep domain modules"`

---

### Task 5.2: Deepen `/app` UI State (`WorkspaceStore`) & Encapsulate `DeviceIdentity`

**Files:**
- Create: `apps/web/src/lib/mvp/workspace-client-store.tsx` (Context + reducer/store exposing semantic commands & selectors)
- Modify: `apps/web/src/lib/mvp/device-label.ts` (own `lyga_last_device_id` + `lyga_browser_id`)
- Modify: `apps/web/src/app/app/WorkspaceClient.tsx`
- Modify: `apps/web/src/components/mvp/WorkspaceComposer.tsx`, `WorkspaceModals.tsx`, `WorkspaceRailPanel.tsx`, `WorkspaceCategoryView.tsx`, `WorkspaceStream.tsx`
- Modify: `apps/web/src/app/app/Workspace.module.css` (split modal/rail/category styles where helpful)

- [ ] **Step 1: Encapsulate `lyga_last_device_id` in `device-label.ts`**
- [ ] **Step 2: Push leaf UI state (`draft`, file input refs, modal drafts, `editingDeviceId`) into owning components**
- [ ] **Step 3: Replace the 53-prop `useWorkspaceActions` / 19-prop `useWorkspaceSync` / 18-prop `useWorkspaceComposerActions` wiring with `WorkspaceStore` seam**
- [ ] **Step 4: Run full verification (`typecheck`, `test`, `build`, `test:e2e`)**

Run: `pnpm.cmd typecheck; pnpm.cmd test; pnpm.cmd build; pnpm.cmd test:e2e`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "refactor(app): deepen WorkspaceStore seam and push leaf UI state into owning components"`

---

### Task 5.3: Stream Safari/Firefox Downloads via SW & Offload Heavy Crypto/ZIP/QR to Workers

**Files:**
- Modify: `apps/web/public/sw-preview.js` (support `Content-Disposition: attachment` streaming downloads)
- Modify: `apps/web/src/lib/mvp/multipart-client.ts` (route non-FSA fallback downloads through SW stream)
- Create: `apps/web/src/lib/mvp/zip-crc.worker.ts` (or shared worker module)
- Modify: `apps/web/src/lib/mvp/zip.ts`, `workspace-blobs.ts` (bound export concurrency, stream/guard >4 GiB archives, workerize CRC32)
- Modify: `apps/web/src/app/login/MobileQrScannerModal.tsx` (workerize `jsqr` decoding)
- Test: `apps/web/src/lib/mvp/zip.test.ts`, `range-stream.test.ts`

- [ ] **Step 1: Write failing tests for >4 GiB ZIP guard & SW attachment streaming headers**
- [ ] **Step 2: Implement SW attachment streaming + Web Worker offloading**
- [ ] **Step 3: Run full verification (`typecheck`, `test`, `build`, `test:e2e`)**

Run: `pnpm.cmd typecheck; pnpm.cmd test; pnpm.cmd build; pnpm.cmd test:e2e`
Expected: PASS.

- [ ] **Step 4: Commit**

`git commit -m "perf(media): stream fallback v2 downloads via SW and offload ZIP/QR work to Workers"`

---

## Pre-PR Gate (After Each Track)

Before opening a PR to `pre-prod` or promoting to `main`:
1. Run `pnpm.cmd typecheck`, `pnpm.cmd test`, `pnpm.cmd build`, `pnpm.cmd test:e2e` and confirm 100% pass.
2. Run `qa` skill/subagent against `.agents/qa-matrix.md`.
3. Run `principal-pr-review` skill/subagent and resolve any findings until `APPROVE`.
4. Update `development.md` (Decision Log, Changelog, Open Next Steps).
