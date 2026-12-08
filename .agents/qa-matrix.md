# Lyga — QA Matrix (`.agents/qa-matrix.md`)

This matrix defines verification checks for `qa` and `principal-pr-review` once `apps/web` is scaffolded.

## Viewport & Theme Matrix
- **Viewports:** `390×844` (mobile), `768×1024` (tablet), `1440×900` (desktop)
- **Themes:**
  - Landing (`/`): Light mode ("Daylight Studio Utility": `#FFFFFF` page, `#F6F7F9` surface, `#E5E7EB` borders, `#115E59` Deep Spruce primary accent)
  - Workspace (`/app`): Dark mode ("Mineral Split-Rail": `#0a0f0e` main canvas, `#0d1312` rail, `#101716` elevated surfaces, `#14b8a6` accents)

## Landing Page Checklist (`/`)
- **Hero (`/`):** Headline (`DM yourself the important stuff.`), subheadline, primary CTA, and interactive feed preview tabs (`All`, `Media`, `Links`, `Files`) filter sample items cleanly.
- **Comparison (`DmFeedSection` / `ComparisonSection`):** Readable on mobile and desktop without horizontal overflow.
- **Pricing Cards:** `Starter (Free)` (`£0/mo`, 250 MB/file, 1 GB active storage, 3-day expiry, 2 devices, 1 active 1h/24h single-item Drop Link `<= 250 MB`) and `Pro` (`£5/mo` Early Bird / `£8/mo` Standard / `£45/yr`, 5 GB/file, 100 GB persistent vault, 5 devices, unlimited Drop Links v2, HEIC → JPG, Desktop Save to Folder).

## Domain & Security Non-Negotiables
- **Zero Tailwind CSS:** No Tailwind classes or config; Mantine UI + CSS Modules only.
- **Accessibility:** Keyboard navigation for tabs/accordion/modal, visible focus rings, and WCAG AA contrast (`#065F46` on `#D1FAE5` for the `Encrypted` badge).
- **E2EE (Phase 2 MVP):** `#wmk=`, `#k=`, and `#key=` URL fragments must never be sent in API requests or logged server-side.

## Phase 2 Multi-Device Identity, Pairing & Naming Checklist
- **Same-Browser Email Re-Login:** Signing out (`DELETE /api/auth/session`) and signing back in with email/password on the same browser reuses the existing device slot via `lyga_browser_id` (`client_instance_id`) without creating a duplicate device or losing its custom name/color.
- **Same-Browser QR Re-Login:** Scanning `/login` QR from a previously paired browser at `2/2` devices reuses its slot without triggering `2-device limit reached`.
- **Incognito / 3rd Browser at 2-Device Limit:**
  - **QR flow (`/qr-approve`):** Displays `2 of 2 devices are already paired` with one-tap `Replace & Unlock`; expired QR (`410`) never deletes a paired device.
  - **Email flow (`/app`):** Returns `403 DEVICE_LIMIT` and displays one-tap `Replace & Continue` (`POST /api/mvp/workspace/replace-device`) without silently hijacking `devices[0]`.
- **Server-Authoritative Name & Color Parity:** Devices drawer dots and chat thread sender captions share `workspace_devices.color_slot` (`0..3`); two active devices with the same OS default label never misclassify each other's messages as `isSelf`.
- **Disconnected Device Enforcement:** Revoked/replaced browsers receive `401` on `/api/mvp/*` actions and redirect cleanly to `/login?disconnected=1`.
