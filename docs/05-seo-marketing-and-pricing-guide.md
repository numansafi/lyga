# Lyga — SEO, Marketing & Pricing Guide

**Last updated:** 2026-12-09  
**Target domain:** `https://uselyga.com`

---

## 1. SEO & AI-SEO Audit & Implemented Improvements

### Issues Identified
- `/robots.txt` and `/sitemap.xml` previously returned HTTP `404`.
- Missing `<link rel="canonical">` tags and `www.uselyga.com` → `uselyga.com` canonical redirect.
- Missing JSON-LD structured data (`Organization`, `WebSite`, `SoftwareApplication`, `FAQPage`) and AI-readable endpoints (`/llms.txt`, `/pricing.md`).
- Collapsed FAQ answers and non-active comparison tabs in `DmFeedSection.tsx` were omitted from the initial SSR DOM.
- Homepage lacked a standalone 40–60 word extractable definition block (`What is Lyga?`) and internal links to `/compare`, `/guides`, and `/security`.
- Private/auth routes (`/app`, `/login`, `/pair`, `/qr-approve`, `/reset-password`, `/auth/*`) lacked explicit `noindex, nofollow` directives.

### Changes Implemented
- **Centralized SEO config & content (`apps/web/src/lib/seo.ts`):**
  - Defined `SITE_NAME`, `SITE_TITLE` (`Lyga — Send 4K Videos & Files Phone to PC (Encrypted)`), `SITE_DESCRIPTION`, `SITE_FAQS`, `SEO_GUIDES`, `SEO_COMPARISONS`, and `buildHomepageJsonLd()`.
  - *Note:* Google retired `FAQPage` rich snippets in SERPs, but `FAQPage` JSON-LD is kept for AI answer engines (ChatGPT, Perplexity, Claude).
- **Crawlability, Canonicalization & Indexing:**
  - `apps/web/src/lib/hosts.ts`: Added `308` redirect from `www.uselyga.com` to `uselyga.com` (keeping `/app` and auth routes as single-hop redirects to `app.uselyga.com`).
  - `apps/web/src/app/robots.ts`: Allows `/`, `/llms.txt`, `/pricing.md`, `/privacy`, `/terms`; disallows `/app`, `/login`, `/auth/`, `/pair`, `/qr-approve`, `/reset-password`, `/drop/`, `/try`, `/api/`; links `sitemap.xml`.
  - `apps/web/src/app/sitemap.ts`: Exposes `/`, `/compare`, `/compare/*`, `/guides`, `/guides/*`, `/security`, `/pricing.md`, `/privacy`, and `/terms`.
  - `apps/web/src/app/layout.tsx`, `page.tsx`, `privacy/page.tsx`, `terms/page.tsx`: Configured `metadataBase`, `alternates.canonical`, OpenGraph, and `robots`/`googleBot` directives.
  - `apps/web/src/app/app/page.tsx` & `apps/web/next.config.ts`: Added `noindex, nofollow` metadata and `X-Robots-Tag` headers for private/auth routes.
- **AI-SEO & On-Page Content:**
  - `apps/web/src/app/llms.txt/route.ts` & `apps/web/src/app/pricing.md/route.ts`: Machine-readable product, security, guide, comparison, and multi-currency pricing endpoints.
  - `apps/web/src/components/DmFeedSection.tsx`:
    - Added standalone 56-word extractable definition block (`"One private feed for all your devices."`).
    - Rendered all 9 FAQ answers and all 3 comparison tabs in initial SSR HTML using `hidden`.
    - Added contextual internal links to `/compare`, `/guides`, and `/security`.
    - Updated Pro cards to outcome-focused Pro triggers (*5 GB Full-Res 4K Videos & Files*, *100 GB Storage That Never Expires*, *Desktop Folder Auto-Save*, *Pro Share Albums & Locks*).
  - `apps/web/src/app/page.tsx`: Dynamically code-split `DualDevicePreview` out of the initial landing bundle.
- **Verification:** `pnpm.cmd test` (254/254), `pnpm.cmd typecheck`, `pnpm.cmd build` (52/52 pages), and Playwright E2E (`host-routing.spec.ts`, `landing.spec.ts`, `responsive.spec.ts`, `upgrade-moments.spec.ts`) all pass.

---

## 2. Marketing & Go-To-Market Playbook

### 1. Own the Sharpest Wedge: "AirDrop for iPhone → Windows"
Keep the homepage (`uselyga.com`) platform-agnostic so Mac/Android/Linux users do not bounce, while aiming outbound content and ads at **iPhone users on Windows PCs** (video editors, photographers, creators, developers):
- **Hook:** *"Getting a 4K video off an iPhone onto a Windows PC shouldn’t need a cable, iCloud, or WhatsApp ruining the quality."*
- **Proof:** Open `uselyga.com` in Chrome on Windows → scan QR → 4K `.MOV` lands straight in a Windows folder via **Desktop Folder Auto-Save** (or converts `.HEIC` → `.JPG` in 1 click).

### 2. High-Intent SEO Landing Pages (Live)
12 dedicated SEO pages are live and indexed under `/compare/*` (5 comparisons) and `/guides/*` (7 guides), plus `/security`, including:
- `/compare/airdrop-alternative-iphone-windows`
- `/compare/send-large-files-without-whatsapp-compression`
- `/compare/lyga-vs-localsend-and-pairdrop`
- `/guides/send-files-phone-to-pc`
- `/guides/send-4k-video-iphone-to-windows`
- `/guides/convert-iphone-heic-to-jpg-on-windows`

### 3. Short-Form "Show, Don't Tell" Video Demos *(Pending)*
Repurpose clips from `apps/web/public/videos/` into 15–25 second side-by-side videos for TikTok, Reels, YouTube Shorts, and X:
1. **Compression Split-Screen:** Send the same 4K clip via WhatsApp *"Message Yourself"* vs. Lyga — zoom in on bitrate/resolution loss vs. original quality.
2. **10-Second QR Flow:** Film phone + Windows monitor in one shot: open browser → scan QR → file saves straight into a Windows folder.
3. **Asleep-PC Test:** Send a file from phone over 5G while laptop is closed, then open the laptop and show it already synced (beats LocalSend/PairDrop).

### 4. Community Distribution & Third-Party Consensus *(Pending)*
- **AI-SEO Directory Citations:** Submit Lyga to **AlternativeTo**, **Product Hunt**, and **G2** so ChatGPT, Perplexity, and Google AI Overviews have third-party citations to recommend.
- **Entity Linking:** Once social/directory profiles are live, add `sameAs` URLs to `Organization` JSON-LD in `apps/web/src/lib/seo.ts`.
- **Reddit & Forums:** Monitor `r/iphone`, `r/Windows11`, `r/videography`, `r/editors`, and `r/photography` for threads asking how to move 4K video from iPhone to PC.
- **Hacker News (`Show HN`) & Product Hunt:** Lead with client-side AES-256-GCM encryption (`#wmk=` and `#key=` stay in URL fragments) and zero desktop install.

### 5. Viral Loop via Share Links (`/drop/[token]`) *(Live)*
`DropRecipientView.tsx` includes a recipient footer CTA: *"Shared with end-to-end encryption via Lyga — Send your own files free →"*.

### 6. Telemetry & Conversion Tracking *(Live)*
PostHog events (`LandingAnalytics`, `device_combo_selected`, `cta_clicked`, `pro_modal_opened`, `pro_checkout_clicked`) track OS pairs, currency choices, and upgrade triggers from `/` and `/try` → `/login` → `/app` → Pro checkout.

---

## 3. Pricing & Multi-Currency Setup

### Current Tiers (`apps/web/src/lib/pricingplan.ts`)
- **Starter (Free):** `£0` / `$0` / `€0` per month, `250 MB`/file, `1 GB` active storage, `3-day` expiry, `2` paired devices, `1` active 24h Share Link.
- **Pro Founder Spot:**
  - **GBP:** `£5/mo` (reg `£8/mo`) or `£45/year` (`£3.75/mo`, Save 25%)
  - **USD:** `$6/mo` (reg `$10/mo`) or `$54/year` (`$4.50/mo`, Save 25%)
  - **EUR:** `€6/mo` (reg `€9/mo`) or `€54/year` (`€4.50/mo`, Save 25%)
  - **Includes:** `5 GB`/file, `100 GB` permanent storage, `5` paired devices, Desktop Folder Auto-Save, 1-click HEIC → JPG, and Share Link albums (up to 50 items, passcode lock, burn-after-download).

### Multi-Currency Checkout (`apps/web/src/lib/stripe.ts` & `/api/billing/checkout`)
- Both `/` (`DmFeedSection.tsx`) and `ProUpgradeModal` (`WorkspaceModals.tsx`) auto-detect currency by region/locale (`GBP`, `USD`, `EUR`) and provide a manual currency toggle persisted in `localStorage` (`lyga:currency`).
- `/api/billing/checkout` accepts `currency` and resolves:
  - `STRIPE_PRO_MONTHLY_USD_PRICE_ID` / `STRIPE_PRO_YEARLY_USD_PRICE_ID`
  - `STRIPE_PRO_MONTHLY_EUR_PRICE_ID` / `STRIPE_PRO_YEARLY_EUR_PRICE_ID`
  - Automatic fallback to `STRIPE_PRO_MONTHLY_PRICE_ID` / `STRIPE_PRO_YEARLY_PRICE_ID` (GBP) if a currency env var is not yet configured.

### Remaining Pricing Action Items
1. **Configure Stripe Price IDs in Vercel:** Create the 4 USD/EUR recurring Prices in Stripe Dashboard and add the 4 env vars above.
2. **Monitor 3-day vs. 7-day Free expiry:** Test whether `7-day` Free expiry improves habit formation and Pro conversion once live cohort data is available.
