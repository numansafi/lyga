# Product Marketing Context

**Document version:** v2
**Last updated:** 2026-12-08

## Product Overview
**One-liner:** DM yourself the important stuff. Send full-size videos, photos, and any file between your phone and computer.
**What it does:** Lyga is a personal cross-device workspace for moving full-resolution 4K videos, RAW photos, links, and code snippets between your phone and computer. Open a browser on desktop, scan a QR code on your phone, and send files without installing desktop software.
**Product category:** Cross-platform file transfer and personal encrypted feed
**Product type:** Web-first SaaS (Next.js) with native iOS and Android companion apps planned for Phase 2
**Business model:** Freemium SaaS
- **Starter (Free):** £0/mo (unlimited text, links, and code; files up to 250 MB each; 1 GB active storage; 3-day rolling expiry; 2 paired devices; 1 active 24h Share Link)
- **Pro:** £5/mo Founder Rate / £8/mo Standard / £45/yr (files up to 5 GB, 100 GB permanent vault, up to 5 paired devices, Desktop Folder Auto-Save, 1-click HEIC to JPG conversion, and 50-item Share Links with passcode lock and burn-after-1)

## Target Audience
**Homepage positioning:** Platform-agnostic (**any phone to any computer** — iOS, Android, Windows, Mac, Linux) so visitors on any setup don't bounce thinking Lyga isn't for them.
**Distribution wedge:** iPhone users on Windows PCs (creators, video editors, photographers, and freelancers) who feel the sharpest AirDrop gap, used for targeted outreach posts while measuring actual demand via `device_combo_selected`.
**Secondary audience:** Developers and multi-device users moving code snippets, `.zip` archives, and screenshots across iOS, Android, Windows, Mac, and Linux.
**Primary use case:** Moving uncompressed 4K videos, RAW photos, and quick links from phone to PC (and back) without compression or size limits.
**Jobs to be done:**
- Send a 1 GB+ 4K `.MOV` or RAW photo batch from iPhone to Windows without plugging in a cable or shrinking quality.
- Drop a link or code snippet on one device and pick it up on another in a searchable timeline.
- Share a single large file with a client via an expiring, encrypted public link.

## Problems & Pain Points
**Core problem:** Moving large, uncompressed files between an iPhone and a Windows PC takes too many steps and usually degrades quality or hits strict size caps.
**Why alternatives fall short:**
- Messaging apps compress photos and cap videos (16 MB on WhatsApp Business API).
- Email and cloud drives feel slow for quick one-off drops and cap attachments at 25 MB.
- Local-only transfer tools (LocalSend, PairDrop) fail when devices sit on different networks or when the laptop is asleep.
**What it costs them:** Lost time re-exporting files, degraded client footage, and cluttered email threads or drive folders.
**Emotional tension:** Annoyance that Apple AirDrop makes Mac-to-iPhone effortless while iPhone-to-Windows still feels broken.

## Competitive Landscape
**Direct:** `fwd` (usefwd.io) — falls short because it lacks a native iPhone app, enforces a 25 MB file cap and 1 GB total limit, sits behind an invite waitlist, and blocks external sharing.
**Direct:** `Blip` — falls short because it lacks a persistent, searchable chat timeline of links, notes, and files.
**Secondary:** `LocalSend` / `PairDrop` — falls short because transfers break across different Wi-Fi networks or when the receiving computer is asleep.
**Indirect:** `WhatsApp "Message Yourself"` / `Email` / `Google Drive` — falls short because they compress media, impose 16–25 MB limits, or bury quick transfers in folders and threads.

## Differentiation
**Key differentiators:**
- **Zero-install desktop onboarding:** Open the web app and scan the live QR code immediately. No `.exe` or `.dmg` installer and no upfront signup wall.
- **Uncompressed multi-gigabyte media:** Full-res 4K video and RAW photo support up to 5 GB per file on Pro.
- **End-to-end encryption in the URL fragment:** The Workspace Master Key stays in the `#wmk=` hash and never touches the server.
- **Smart workflow extras:** Desktop Folder Auto-Save (Windows/Mac), 1-click HEIC to JPG conversion, auto-categorized timeline tabs (All, Media, Links, Code, Files), and encrypted Share Links (up to 50-file albums, passcode lock, and burn-after-download).

## Objections
| Objection | Response |
|---|---|
| "I already use WhatsApp to message myself." | WhatsApp compresses your photos and caps videos. Lyga keeps the original file untouched, up to 5 GB on Pro. |
| "Why not use LocalSend or PairDrop?" | Those require both devices to be awake on the same Wi-Fi network. Lyga works across any network and holds files in an encrypted cloud buffer if your laptop is asleep. |
| "Is my data safe on a web app?" | Files and messages are encrypted in your browser with AES-256-GCM before upload. The server never sees your encryption key. |

**Anti-persona:** Enterprise IT teams looking for managed company file servers, compliance archiving, or multi-user team permissions.

## Switching Dynamics
**Push:** Frustration with compressed WhatsApp exports, 25 MB email limits, and flaky local-only AirDrop clones.
**Pull:** Instant QR pairing in a browser tab with full-resolution files and a clean, searchable feed.
**Habit:** Muscle memory of opening WhatsApp or emailing oneself a link.
**Anxiety:** Worry about losing anonymous browser history if cookies are cleared (solved by prompting to claim an account and set a recovery passphrase after 1–2 transfers).

## Customer Language
**How they describe the problem:**
- "Why is getting a 4K video off my iPhone onto Windows still so painful?"
- "WhatsApp ruins the quality and email says the file is too big."
**Words to use:** full-resolution, uncompressed, zero desktop install, scan QR, persistent feed, encrypted.
**Words to avoid:** revolutionary, seamless, next-gen, empower, leverage, military-grade.

## Brand Voice
| Attribute | Means | Doesn't mean | Example line |
|---|---|---|---|
| Direct | Plain words, short sentences | Hype or buzzwords | "Open Lyga on your PC, scan the QR code, and drop the file." |
| Practical | Focuses on speed and file fidelity | Abstract security lectures | "Your 4K video arrives at full resolution, untouched." |
| Calm | Honest about limits and tradeoffs | Sales pressure | "Free files expire after 3 days. Upgrade to Pro to keep up to 100 GB." |

## Goals
**Business goal:** Convert cross-device users from free QR transfers into paid Pro subscriptions (£5/mo Founder Rate or £45/yr) on the live workspace (`app.uselyga.com`).
**Conversion action:** Interactive `/try` demo engagement and `/login` QR pairing → first file transfer → Pro upgrade via Stripe checkout.

## Messaging & Copy Kit

Use these canonical lines across social profiles, directories, and launches so brand voice and product facts stay consistent. For SEO/AI directories, vary the opening sentence using the channel variants below instead of copy-pasting the exact same block everywhere.

### Canonical Links & Facts
- **Website:** `https://uselyga.com`
- **Interactive Demo:** `https://uselyga.com/try`
- **Web App:** `https://app.uselyga.com`
- **Pricing:** Free (£0/mo, 1 GB, 250 MB/file, 3-day expiry, 2 devices) · Pro (£5/mo Founder Rate or £8/mo Standard / £45/yr, 100 GB, 5 GB/file, persistent, 5 devices)
- **Security:** Client-side AES-256-GCM encryption; Workspace Master Key stays in the `#wmk=` URL fragment and local browser storage—never sent to the server.

### Taglines
- **Primary / Product Hunt (37 chars):** `DM yourself 4K videos, links & files`
- **Brand Motto (29 chars):** `DM yourself the important stuff.`
- **Pain-First (57 chars):** `Send full-res 4K videos & files from phone to PC, E2EE`

### Descriptions by Length
- **Ultra-short (~60 chars):** `Encrypted phone-to-PC feed for 4K videos, links & files.`
- **Meta / Bio (~150 chars):** `Move full-resolution 4K videos, RAW photos, links, and files between your phone and computer in any browser. No desktop install, no compression.`
- **Standard Blurb (Product Hunt / Directories, ~455 chars):**
  > Lyga is a private, encrypted feed for moving 4K videos, photos, links, and files between your phone and computer. Open it in any browser, scan a QR code, and drop what you need — no desktop app to install and no quality compression. Unlike local-only tools, transfers work across any network even if your laptop is asleep, and your encryption key never leaves your devices. Free to start; Pro adds 5 GB files, permanent storage, folder auto-save, HEIC-to-JPG, and share links.

### Social Media Bios
- **X / Twitter:** `DM yourself 4K videos, RAW photos, links & files between phone and PC. Zero desktop install, no compression, end-to-end encrypted in your browser. Try it: uselyga.com/try`
- **LinkedIn:** `Lyga is a browser-based, end-to-end encrypted feed for moving full-resolution 4K videos, photos, links, and files between your phone and computer—without desktop installs or quality loss.`
- **TikTok / YouTube / Instagram:** `Send full-res 4K videos & files from iPhone to Windows/Mac in any browser. No app install. No compression. 👇 uselyga.com/try`
- **GitHub:** `Browser-first, end-to-end encrypted cross-device feed for full-resolution media, links, code, and files.`

### Directory & Community Variants
- **SaaS / Alternative Directories (AlternativeTo, SaaSHub):**
  > A browser-based alternative to AirDrop, LocalSend, and messaging yourself on WhatsApp. Pair any phone and computer with a QR code—no desktop install, no 25 MB caps or media compression, and transfers work across any network even when your PC is asleep.
- **Technical / Developer Communities (Hacker News `Show HN`, Dev directories):**
  > Browser-first cross-device encrypted feed. Files and messages are encrypted client-side with AES-256-GCM before 16 MiB parallel multipart upload; the Workspace Master Key stays in the `#wmk=` URL fragment and local storage so the server never sees plaintext or keys.
- **Founder Story Opener (Product Hunt / Reddit):**
  > I built Lyga because I struggled with moving files, videos, and photos between my own devices without jumping through hoops—WhatsApp compresses 4K video, email caps at 25 MB, and local-only tools break across different networks or when my PC is asleep.

## Learnings
*(Empty for now. Add findings from the 48-hour validation test and early user feedback here.)*
