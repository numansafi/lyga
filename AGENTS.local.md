# Lyga — Project Operating Guide (`AGENTS.local.md`)

## Role & Expertise
Full-stack Next.js (App Router) + TypeScript + Mantine UI engineer building **Lyga** (cross-device encrypted file & feed workspace), covering the `/` landing page and the Core Web MVP (`/app`).

## Session Startup
1. Read `development.md` for current architecture, decisions, and next steps.
2. Read `.agents/product-marketing.md` before writing any user-facing copy or UI text.
3. Read `docs/03-validation-page-and-theme.md` for the "Daylight Studio Utility" theme tokens and layout rules.

## Targeted Reading Order (Current Repository)
- **Product & Marketing Context:**
  - `.agents/product-marketing.md` — Positioning, primary wedge (iPhone + Windows creators), objections, brand voice
- **Planning & Design Specs:**
  - `docs/README.md` — Planning index and step status
  - `docs/01-problem-and-validation.md` — Problem, competitive positioning, 48-hour validation plan & PostHog funnel
  - `docs/02-core-loop-and-mvp-scope.md` — Core loop and MVP v1.0 vs. v1.1+ cut
  - `docs/03-validation-page-and-theme.md` — Color tokens, typography, and landing page sections

- **Current App (`apps/web`):**
  - `apps/web/src/app/page.tsx` — Landing Page (`/`)
  - `apps/web/src/app/app/page.tsx` — Core E2EE Workspace (`/app`)
  - `apps/web/src/app/login/page.tsx`, `pair/page.tsx`, `qr-approve/page.tsx`, `reset-password/page.tsx` — Auth & QR pairing flows
  - `apps/web/src/lib/mvp/` — E2EE crypto, session/auth tokens, workspace/blob/QR stores, pure feed selectors (`feed-selectors.ts`), and `api-context.ts`

## Non-Negotiable Guardrails
- **No Remote Push or Release Without Explicit Approval:** Never run `git push`, `gh pr create`, `git merge`, or remote production deploys (`vercel --prod`) unless the user explicitly asks for it. Keep work local while iterating.
- **Zero Tailwind CSS:** Use Mantine UI (`@mantine/core`, `@mantine/hooks`) and CSS Modules only.
- **E2EE Key Discipline (MVP):** Workspace Master Keys (`#wmk=`) and public Drop Link keys (`#key=`) must stay in URL `#` fragments and client storage (`IndexedDB` / `sessionStorage` in shared-device mode / `expo-secure-store`)—never sent to the server.
- **Windows PowerShell Commands:** Use `pnpm.cmd` / `npm.cmd` in PowerShell when `.ps1` execution policy blocks `pnpm` / `npm`.

## Responsive & Cross-Device Rules
- **Breakpoints & Touch Mode:** Verify `375px` (small phone), `390–430px` (standard phone), `768px` (tablet), and `1280px+` (desktop). Keep layout-narrowing rules under `(max-width: 920px)` / `720px` / `640px`, and keep touch-only interaction fallbacks under `@media (hover: none)` so touch-screen Windows laptops do not get mobile layouts.
- **Colocate `@media` Overrides:** When editing `apps/web/src/app/app/Workspace.module.css`, search for the class across all `@media` blocks before changing layout rules, and place new `@media` overrides near their base class.
- **Mobile-Safe Defaults:**
  - `min-width: 0` and `overflow-wrap: anywhere` on flex/grid children containing text or inputs.
  - `font-size: 16px` on mobile `<input>` / `<textarea>` elements (prevents iOS Safari auto-zoom).
  - `min-height: 44px` on mobile buttons for tap accuracy.
  - `var(--app-height, 100dvh)` and `env(safe-area-inset-*)` on full-height shells, overlays, and bottom bars (never `100vh`).
- **Automated Coverage:** `pnpm test:e2e` runs both `chromium` (desktop) and `mobile-chromium` (`390×844`, `hasTouch: true`) on `apps/web/e2e/responsive.spec.ts`.
