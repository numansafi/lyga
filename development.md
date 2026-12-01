# Lyga — Engineering & Product Brain (`development.md`)

**Remote Repository:** `https://github.com/numansafi/lyga.git`

## Product Overview & Positioning
**Lyga** is a personal cross-device encrypted feed ("DM yourself the important stuff") for moving full-size 4K videos, photos, links, code snippets, and files between phone and computer without desktop installs or media compression.
- **Positioning:** Platform-agnostic **phone ↔ computer** on the homepage (iOS, Android, Windows, Mac, Linux); `iPhone + Windows` is used as a targeted outreach wedge, with real demand measured via `device_combo_selected`.
- **Tiers:**
  - **Starter (Free — £0/mo):** Unlimited text, links & code; files up to 500 MB each; 2 GB active storage; 7-day rolling auto-expiry; 2 paired devices.
  - **Pro (£5/mo Early Bird / £8/mo Standard):** Files up to 5 GB; 100 GB persistent vault; up to 5 paired devices; public Drop Links; 1-click HEIC → JPG conversion.

## Tech Stack
- **Web App (`apps/web`):** Next.js `16.4.6` (App Router, Turbopack) + TypeScript `7.0.2` + Mantine UI `9.8.2` + CSS Modules (zero Tailwind CSS)
- **Database, Auth & Realtime:** Supabase (PostgreSQL + Realtime Broadcast + RLS + Google OAuth / Email OTP / Password Auth)
- **Storage:** Cloudflare R2 (presigned URLs + 5 MB parallel multipart E2EE uploads/downloads, with `.lyga-dev-data/` local fallback)
- **Billing:** Stripe (`stripe`, `/api/billing/checkout`, `/api/billing/portal`, `/api/billing/webhook`)
- **Observability & Analytics:** Sentry (`@sentry/nextjs`, org `lyga`, project `lyga-web`, EU `de.sentry.io`, `#wmk=`/`#key=`/`#k=` scrubbed) + PostHog (`posthog-js`, lazy-loaded)
- **Testing & CI:** Node test runner (`apps/web/src/**/*.test.ts`), Playwright E2E (`apps/web/e2e/*.spec.ts`), GitHub Actions (`.github/workflows/`), Dependabot (`.github/dependabot.yml`)
- **Hosting & Environments:** Vercel (`lhr1`, `vercel.json`) — PR Previews (`dev.uselyga.com` → `lyga-dev` Supabase) and Production on `main` (`uselyga.com` → `lyga-prod` Supabase)
- **Mobile (Phase 2):** Expo (React Native + Expo Router + `expo-share-intent`)

## Current Repository Map
- `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `vercel.json`, `.env.example` — Monorepo root & Vercel config
- `.github/workflows/`, `.github/dependabot.yml` — CI checks & weekly dependency updates
- `supabase/migrations/0002`–`0013` — Workspaces, Auth workspaces, feedback, waitlist drop (`0005`), Stripe billing (`0006`), upload sessions (`0007`), workspace key wrap (`0008`), device approvals & PIN limits (`0009`–`0011`), device identity/color (`0012`), QR login challenges (`0013`)
- `brand/` — Official Lyga logo kit (`brand/svg/`, `brand/png/`, `brand/README.md`)
- `apps/web/public/` — Favicons, PWA icons (`180`/`192`/`512`), `site.webmanifest`, `og-image.png`, and `sw-preview.js` (Service Worker Range streaming)
- `apps/web/src/app/` — `/` (`page.tsx`), `/app` (`app/page.tsx`), `/login`, `/pair`, `/qr-approve`, `/reset-password`, `/auth/callback`, `/privacy`, `/terms`
- `apps/web/src/app/api/` — `auth/session`, `billing/{checkout,portal,webhook}`, `mvp/{workspace,workspace/key,workspace/replace-device,items,devices,pair,qr-login,qr-login/approve,device-approve,feedback,upload-url,download-url,upload-multipart/*,blobs/[key]/*}`
- `apps/web/src/components/` — Landing sections (`LandingHeader`, `HeroSection`, `HeroFeedPreview`, `DmFeedSection`, `HighlightsSection`, `ComparisonSection`, `PricingSection`, `FaqSection`, `LygaQrCode`) + `mvp/` (`WorkspaceHeader`, `WorkspaceRailPanel`, `WorkspaceStream`, `WorkspaceComposer`, `WorkspaceCategoryView`, `WorkspaceModals`, `WorkspacePreviewModal`, `DarkFileBadge`)
- `apps/web/src/lib/` — `analytics.ts`, `email-validation.ts`, `local-json-store.ts`, `pricingplan.ts`, `sentry-scrub.ts`, `stripe.ts`, `supabase-admin.ts`, `supabase-browser.ts`, plus `mvp/` (`crypto.ts`, `qr-crypto.ts`, `key-store.ts`, `workspace-store.ts`, `blob-store.ts`, `device-approve-store.ts`, `qr-login-store.ts`, `feed-selectors.ts`, `api-context.ts`, `auth.ts`, `session.ts`, `useWorkspaceSync.ts`, `useWorkspaceActions.ts`, `useWorkspaceComposerActions.ts`, `useWorkspacePreview.ts`, `use-qr-login.ts`, `workspace-realtime.ts`, `range-stream.ts`, `sw-preview-client.ts`, `multipart-client.ts`, `zip.ts`)
- `apps/web/e2e/` — Playwright specs (`api-routes`, `auth-and-security`, `landing`, `multi-device-qr`, `sync-pin-and-approval`, `workspace`)
- `.agents/` — `product-marketing.md` and `qa-matrix.md`
- `docs/` — Planning & design specs (`README.md`, `01-problem-and-validation.md`, `02-core-loop-and-mvp-scope.md`, `03-validation-page-and-theme.md`)

## Decision Log (ADRs)
| Date | Decision | Rationale |
| --- | --- | --- |
| 2026-11-21 | Brand renamed to **Lyga** | Short, memorable, no App Store file-transfer conflicts (unlike `Feli`/`Feil`). |
| 2026-11-21 | Build **48-hour Validation Landing Page** first (`/`), then Core Web MVP (`/app`) | De-risk willingness to pay (£5/mo Pro Founder Spot) before building full E2EE/R2 infrastructure. |
| 2026-11-21 | Pricing in `£` (`£0` / `£5` Early Bird / `£8` Standard) with PostHog tracking | Undercuts WeTransfer Starter ($8/mo) and matches Send Anywhere Lite ($5.99/mo) with 100 GB vault. |
| 2026-11-21 | Free tier set to **500 MB/file, 2 GB active storage, 7-day auto-expiry** | Allows users to test a real 30–60s 4K `.MOV` clip (150–400 MB) while preserving Pro upgrade incentives. |
| 2026-11-21 | **"Daylight Studio Utility"** light theme (`#FFFFFF`, `#F6F7F9`, `#115E59` Deep Spruce official accent, `#065F46`/`#D1FAE5`; Harvard Crimson `#A51C30` & Electric Vermilion `#E14D2A` saved as alternate presets) | High-trust editorial contrast (7.6:1 AAA on white) while avoiding generic dark-mode or blue cloud templates. |

| 2026-11-22 | Redesigned landing feed into a **DM-style thread (`DmFeedSection`)** with 1-vs-1 tabbed comparison (`vs. Messaging yourself` default), redacted-bar security split, double-tick pricing, and hairline FAQ accordion | Keeps the entire landing experience cohesive with the "DM yourself" metaphor while eliminating mobile horizontal scroll and technical jargon. |
| 2026-11-22 | Keep homepage copy platform-agnostic (**phone and computer**), using `iPhone + Windows` only as an outreach wedge | Prevents Android/Mac/Linux visitors from bouncing on the landing page while still letting PostHog `device_combo_selected` measure which setup converts best. |
| 2026-11-28 | `/app` uses **Mineral Split-Rail** dark theme (`#0a0f0e`, `#0d1312`, `#101716`, `#14b8a6` accents) while `/` stays **Daylight Studio Utility** | Separates the high-trust light editorial landing page from a focused, low-glare workspace for media/files. |
| 2026-11-30 | Removed SSE `/api/mvp/events` in favor of **Supabase Realtime Broadcast + polling fallback** | Eliminates Vercel 300s serverless function timeouts while keeping live multi-device sync resilient to WebSocket blocks. |
| 2026-12-01 | Two-stage Vercel release workflow (`feature branch → PR to pre-prod (dev.uselyga.com) → merge PR pre-prod → main (uselyga.com)`) | Keeps `dev.uselyga.com` as the stable pre-prod testing domain while using `--merge` from `pre-prod → main` to keep branches in sync. |

## Changelog
- **2026-12-01 (Durable `HttpOnly` `lyga_client_id` Cookie & PWA Label Alignment):**
  - Added server-issued `HttpOnly` `lyga_client_id` cookie (`resolveClientInstanceIds`, `setClientIdCookie` in `api-context.ts`) prioritized ahead of `localStorage` `lyga_browser_id` across `/api/mvp/workspace`, `/api/mvp/workspace/key`, `/api/mvp/pair`, `/api/mvp/qr-login`, and `/api/mvp/workspace/replace-device` so sign-out → QR re-login reuses the same device even when `localStorage` is evicted.
  - Cleared `lyga_client_id` on shared-device sign-out (`lyga_shared=1` in `DELETE /api/auth/session`) and account deletion (`DELETE /api/mvp/workspace`), and aligned `?label=` handling between `login/page.tsx` and `/api/mvp/workspace/key`.
- **2026-12-01 (Vertical QR Card, Mobile QR Scanner & Shared-Device Mode):**
  - Stacked `.qrCard` vertically in `Workspace.module.css` so `"Pair your phone"`, subtitle, and single-line `"Copy pair link"` button have full width.
  - Added `MobileQrScannerModal.tsx` (`jsqr` + `BarcodeDetector`, `camera=(self)` `Permissions-Policy`, `parseAllowedPairQrUrl` origin/path validation) on `/login`.
  - Added `"This is a shared device"` mode (`lyga_shared` session-only cookies across `/api/auth/session`, `/api/mvp/workspace`, `/api/mvp/workspace/key`, and `replace-device`, plus `sessionStorage`-scoped `key-store.ts` cleared on sign-out) and Sentry `ignoreErrors` filter.
  - Fixed item delete race (`useWorkspaceActions.ts`, `useWorkspaceSync.ts`, `app/page.tsx`) via `inFlightDeleteIdsRef` + `pendingDeleteRef` filtering and idempotent `404` handling.
- **2026-12-01 (Device Disambiguation — PWA Label, Auto-Numbering & Peer Rename):**
  - Added standalone PWA detection (`isStandalonePwa()` in `device-label.ts`, passed via `GET /api/mvp/workspace?label=...`) so Home-Screen PWAs label as `<OS> · App` (e.g., `iPhone · App`) instead of `iPhone · Safari`.
  - Added `deduplicateDeviceLabel` in `workspace-store.ts` to auto-number duplicate device labels (`iPhone · Safari` → `iPhone · Safari (2)`) across attach, pair, and replace flows.
  - Enabled renaming any connected device (including peer devices) in `WorkspaceRailPanel.tsx` via `editingDeviceId` + `PATCH /api/mvp/devices`.
- **2026-12-01 (Fix Safari Realtime WebSocket CSP & `SecurityError` Fallback):**
  - Added `wss://*.supabase.co` to `Content-Security-Policy` `connect-src` in `apps/web/next.config.ts` so Safari/WebKit permits Supabase Realtime WebSockets instead of throwing `SecurityError: The operation is insecure.`.
  - Extracted `subscribeWorkspaceRealtime` (`apps/web/src/lib/mvp/workspace-realtime.ts` + `workspace-realtime.test.ts`) and delegated from `useWorkspaceSync.ts` so blocked WebSockets (e.g., Safari Lockdown Mode / proxy blocks) never crash React's `useEffect` and fall back cleanly to 4s polling.
- **2026-11-30 (Remove Redundant SSE `/api/mvp/events` & Fix `useWorkspaceSync` Unmount Guard):**
  - Removed `/api/mvp/events` SSE endpoint and client `EventSource` in `useWorkspaceSync.ts` to eliminate Vercel 300s serverless timeouts (`Vercel Runtime Timeout Error`). Supabase Realtime Broadcast + 12–15s poll fallback already cover live sync.
  - Added `disposed` guard in `useWorkspaceSync.ts` `useEffect` so `supabase.removeChannel` emitting `CLOSED` during cleanup cannot re-arm a 4s polling interval.
  - Stubbed `publishWorkspaceEvent` in `events.ts` as a no-op and updated `multi-device-qr.spec.ts` & `.agents/qa-matrix.md`.
- **2026-11-28 (Category Table C1, Responsive Chat Layout, Key Recovery & SW Range Streaming):**
  - Redesigned `WorkspaceCategoryView.tsx` into the **C1 Aligned Minimalist Table** (`44px` rows, `28px` thumbnails/icons, aligned Device/Size/Time columns, 1 primary action + `⋯` Mantine `<Menu>`), and widened `.messageStream > *` / `.composerBar` to `100%` with `14px` bubble spacing.
  - Added responsive extension-preserving filename truncation (`splitFileNameParts`, `formatBubbleFileName` in `feed-selectors.ts`) and 2-line bubble clamping.
  - Added Service Worker HTTP Range streaming (`public/sw-preview.js`, `range-stream.ts`, `sw-preview-client.ts`) for large v2 E2EE video previews + CSP `blob:` updates in `next.config.ts`.
  - Fixed `GET /api/mvp/workspace/key` `device_limit` read (`allowDeviceLimitRead = true`), added post-recovery password sync banner, and added the `Reset encrypted data & start fresh` escape hatch (`resetWorkspaceKeyAndFeed`).
- **2026-11-28 (Mineral Split-Rail `/app` Redesign & Workspace Polish):**
  - Restyled `/app` (`Workspace.module.css`, `app/page.tsx`) into the **Mineral Split-Rail** palette (`#0a0f0e` main canvas, `#0d1312` rail, `#101716` elevated surfaces, `1px` neutral hairlines, and restrained `#14b8a6` Deep Spruce accents).
  - Hardened workspace key reset/sync UX (`WorkspaceKeyBanners.tsx`, `api/mvp/workspace/key/route.ts`), upload cancellation during client-side encryption (`useWorkspaceComposerActions.ts`), and media tile `aria-label` (`WorkspaceCategoryView.tsx`).
- **2026-11-28 (Unified Device Identity, QR/Email Replacement & `0012`/`0013` Migrations):**
  - Added `client_instance_id` (`lyga_browser_id`) and persistent `color_slot` (`0..3`) in `supabase/migrations/0012_device_identity_and_color.sql` plus `supabase/migrations/0013_qr_login_challenges.sql`.
  - Unified device resolution around `resolveOrAttachUserWorkspace` & `pairDeviceByCode` (with `23505` insert-conflict recovery and explicit `device_limit`), added `POST /api/mvp/workspace/replace-device` (`Replace & Continue`), and added one-tap `Replace & Unlock` with active-challenge verification on `/qr-approve`.
  - Standardized server-authoritative device names, `DEVICE_PEER_COLORS` parity across Devices drawer and chat bubbles, `isSelf` isolation for duplicate OS labels, SSE `401` enforcement, `syncWrappedKeyForPasswordAuth` key-clobber guard (`hasExistingData`), and `workspaceFetch` `401` disconnect redirect.
- **2026-11-28 (Sentry, IaC, Workspace Refactor, Sync PIN & Approval Hardening):**
  - Added `@sentry/nextjs` (`lyga/lyga-web`, EU region `de.sentry.io`) with Vercel `environment` separation (`preview` vs `production`), CSP `connect-src` allowlist, and E2EE `#wmk=`/`#key=`/`#k=` scrubbing (`sentry-scrub.ts` + tests).
  - Added `.github/dependabot.yml` (weekly `npm` updates) and `vercel.json` (explicit Next.js build/region config for pre-prod and prod).
  - Refactored `apps/web/src/app/app/page.tsx` from ~3,301 lines down to 917 lines (`WorkspaceHeader`, `WorkspaceRailPanel`, `WorkspaceComposer`, `WorkspaceCategoryView`, `WorkspaceStream`, `DarkFileBadge`, `useWorkspaceSync`, `useWorkspacePreview`, `useWorkspaceComposerActions`, `useWorkspaceActions`).
  - Hardened Sync PIN & 1-tap ECDH device approval (`device-approve/route.ts`, `pin-pepper/route.ts`, `device-approve-store.ts`, `0008`–`0010` migrations with RLS and atomic `consume_sync_pin_attempt` RPC).
- **2026-11-27 (Architecture & Perf Pass):** Fixed `next build` `/_not-found` + `outputFileTracingRoot` & added `'lucide-react'` to `optimizePackageImports`; extracted `local-json-store.ts`, `api-context.ts`, `feed-selectors.ts`, `workspace-blobs.ts`, `use-qr-login.ts`, and dynamic `WorkspacePreviewModal`; lazy-loaded `posthog-js` (`/` First Load JS 246 kB → 124 kB); gated `/app` 4s polling behind SSE fallback, parallelized E2EE/ZIP/store ops, wired `after()` cleanup, added `content-visibility: auto`, and expanded unit tests to 22/22.
- **2026-11-27:** Polished `/app` workspace UI and device management: moved desktop account trigger & dropdown to the top-left of the right rail (with E2EE header, Pair another device, Keyboard shortcuts modal, and Pro/Sign out), reordered rail to Pinned → Storage (`Auto-delete: After 7 days`, `Max 500 MB / file`) → Devices (`1 device · Pair another`), upgraded Media Grid/List segmented toggle, replaced `Select` mode with Gmail-style left master checkbox + direct item checkboxes, and compacted chat attachment bubbles (`32px` Preview/Save icon circles). Added device rename/disconnect (`PATCH`/`DELETE /api/mvp/devices`).
- **2026-11-26:** Implemented Core Web MVP (`/app`, `/pair`, `/api/mvp/*`, `supabase/migrations/0002_workspaces.sql`) with client-side WebCrypto `AES-256-GCM` E2EE (`#wmk=` in `IndexedDB` + URL fragments), Cloudflare R2 + local `.lyga-dev-data/` storage, QR pairing, Midnight Spruce Dark UI, category filtering/search/sort, file/media/link previews + YouTube embed modal, pin/edit/bulk select, upload progress status card, and iOS Safari `visualViewport` + PWA standalone support.
- **2026-11-22:** Added full Lyga brand & logo kit (`brand/` SVGs, PNGs, `1200×630` OG banner, `brand/README.md`), `apps/web/public/` favicons (`favicon.ico`, `#14B8A6` `favicon.svg`, PWA icons, `site.webmanifest`), `layout.tsx` icon/OG image metadata, and `30×30` white logo mark in `LandingHeader.tsx`.
- **2026-11-22:** Polished Deep Spruce Aurora Horizon Hero (`Join Early Access →` ghost pill, curved `4K.MOV`/`DOC.PDF` orbit), replaced stacked sections with `DmFeedSection` (1-vs-1 tabbed comparison, light-theme "What you see vs. What Lyga sees" security card, plain-English pricing, hairline FAQ accordion), and updated `layout.tsx` OpenGraph/Twitter metadata.
- **2026-11-21:** Verified `apps/web` Validation Landing Page (`pnpm test`, `pnpm typecheck`, `pnpm build`, live `/api/waitlist` smoke test), hardened `/api/waitlist` validation, production Supabase guard, and `WaitlistModal` feedback state, and added `waitlist-store.test.ts`.
- **2026-11-21:** Scaffolded monorepo root, `supabase/migrations/0001_waitlist.sql`, and `apps/web` Validation Landing Page (Next.js App Router + Mantine UI + CSS Modules + PostHog + `/api/waitlist`).
- **2026-11-21:** Completed pre-build Step 1 (`01-problem-and-validation.md`), Step 2 draft (`02-core-loop-and-mvp-scope.md`), Step 3 theme & landing page spec (`03-validation-page-and-theme.md`), `.agents/product-marketing.md`, and initial `project-agent-setup` context.

## Open Next Steps
1. Merge/ship open feature branches via `/ship` (two-stage workflow: `pre-prod` on `dev.uselyga.com` → promote `pre-prod` to `main` for `uselyga.com`).
2. Plan & build Phase 2 features: Expo mobile app (`apps/mobile`), public Drop Links (`#key=`), and 1-click HEIC → JPG conversion.
