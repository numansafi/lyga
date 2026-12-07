# Lyga — Repository Context (`AGENTS.md`)

**Lyga** is a personal cross-device encrypted feed ("DM yourself the important stuff") for moving full-resolution 4K videos, photos, links, code snippets, and files between phone and computer without desktop installs or compression.

## Stack & Architecture
- **Web (`apps/web`):** Next.js 16 (App Router, Turbopack) + TypeScript + Mantine UI + CSS Modules (**zero Tailwind CSS**).
- **Backend & Storage:** Supabase (Postgres, Auth, Realtime Broadcast, RLS) + Cloudflare R2 (presigned URLs + 16 MiB parallel multipart E2EE uploads; `.lyga-dev-data/` local fallback).
- **Billing & Telemetry:** Stripe (`/api/billing/*`), Sentry (`#wmk=`/`#key=`/`#k=` scrubbed), PostHog (lazy-loaded).
- **Themes:**
  - Landing (`/`, `page.tsx`): **Daylight Studio Utility** (`#FFFFFF`, `#F6F7F9`, `#115E59` Deep Spruce).
  - Workspace (`/app`, `app/page.tsx`): **Mineral Split-Rail** dark (`#0a0f0e` canvas, `#0d1312` / `#101716` rail & elevated surfaces, `1px` `rgba(255,255,255,0.08)` hairlines, `#14b8a6` / `#2dd4bf` mint accents, `296px` right rail).

## Non-Negotiable Guardrails
- **Zero Tailwind CSS:** Use Mantine UI (`@mantine/core`, `@mantine/hooks`) and CSS Modules only.
- **E2EE Key Discipline:** Workspace Master Keys (`#wmk=`) and Drop Link keys (`#key=`) stay in URL `#` fragments and client storage (`IndexedDB` / `sessionStorage` in shared-device mode)—never sent to the server.
- **No Unapproved Push/PR/Deploy:** Never run `git push`, `gh pr create`, `git merge`, or `vercel --prod` unless explicitly asked.
- **Windows PowerShell:** Use `pnpm.cmd` / `npm.cmd` when `.ps1` execution policy blocks `pnpm` / `npm`.
- **Responsive & Touch Rules:** Verify `375px`, `390–430px`, `768px`, and `1280px+`. Keep touch-only fallbacks under `@media (hover: none)`, colocate `@media` overrides near their base class in `Workspace.module.css`, use `var(--app-height, 100dvh)` (never `100vh`), `16px` mobile inputs, `44px` mobile tap targets, and `min-width: 0` on flex/grid text containers.

## Product & Copy Voice
- **Tiers:** Starter Free (£0/mo, 1 GB, 250 MB/file, 3-day expiry, 2 devices) · Pro (£5/mo Early Bird / £8/mo or £45/yr, 100 GB, 5 GB/file, persistent, 5 devices).
- **Voice:** Direct, practical, calm. Plain words ("End-to-end encrypted", "Uploads don't expire"). Avoid hype/buzzwords ("seamless", "revolutionary", "military-grade").

## Key Paths
- `apps/web/src/app/page.tsx` (Landing `/`) · `apps/web/src/app/app/page.tsx` + `Workspace.module.css` (Workspace `/app`)
- `apps/web/src/components/mvp/` (Workspace UI) · `apps/web/src/lib/mvp/` (E2EE crypto, stores, sync hooks)
- `apps/web/src/app/api/` (Auth, billing, MVP routes) · `apps/web/e2e/` (Playwright specs)

## Commands (Windows PowerShell)
`pnpm.cmd test` · `pnpm.cmd typecheck` · `pnpm.cmd build` · `pnpm.cmd test:e2e`

## Gotchas & Workflow
- **Sync:** Supabase Realtime Broadcast + polling fallback (SSE `/api/mvp/events` was intentionally removed).
- **CSP & Streaming:** `apps/web/next.config.ts` enforces strict CSP (`wss://*.supabase.co`, `blob:` for `public/sw-preview.js` Range streaming).
- **Database:** Postgres schema & RLS policies live in `supabase/migrations/` (`0001`–`0017`).
- **Tests:** Unit tests use Node's built-in test runner (`apps/web/src/**/*.test.ts`, not Jest/Vitest); `test:e2e` runs desktop + `mobile-chromium` (`390×844`, including `responsive.spec.ts`).
- **Release Flow:** Feature branch → `pre-prod` (`dev.uselyga.com`) → `main` (`uselyga.com`).

## Deeper Project Docs (Read Only When Needed)
- `development.md` — Read before multi-file features or architectural changes (repo map, ADRs, changelog).
- `AGENTS.local.md` — Detailed engineering & responsive checklists.
- `.agents/product-marketing.md` — Positioning, wedge (`iPhone + Windows`), objections, and copy rules.
- `.agents/qa-matrix.md` & `docs/03-validation-page-and-theme.md` — QA coverage and landing page theme tokens.
