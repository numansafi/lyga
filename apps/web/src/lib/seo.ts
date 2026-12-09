import { normalizeHost, stripPort } from './hosts.ts';
import { CURRENCY_PRICING, PLANS, SUPPORTED_CURRENCIES } from './pricingplan.ts';

export const MARKETING_SITE_URL = 'https://uselyga.com';
export const SITE_NAME = 'Lyga';
export const SITE_TITLE = 'Lyga — Encrypted File Transfer: Phone to PC & 4K Video';
export const SITE_DESCRIPTION =
  'Encrypted cross-device file transfer for 4K videos, RAW photos, links, and any file between phone and PC. No desktop install. Start free up to 250 MB.';
export const SEO_LAST_MODIFIED = '2026-12-08';

export interface FaqItem {
  value: string;
  question: string;
  answer: string;
}

export const SITE_FAQS: readonly FaqItem[] = [
  {
    value: 'devices',
    question: 'Which devices work with Lyga?',
    answer:
      'Any device with a browser: phones, tablets, laptops, and desktops (iPhone, iPad, Android, Windows, Mac, or Linux). Send phone-to-PC, computer-to-computer, or tablet-to-phone with no desktop install.',
  },
  {
    value: 'privacy',
    question: 'Can Lyga see my photos or files?',
    answer:
      'No. Everything is encrypted on your device before upload, and your key never leaves your devices. On a shared or work computer, turn on Shared Device mode so keys wipe automatically when you sign out.',
  },
  {
    value: 'share-links',
    question: 'Do people I share links with need a Lyga account?',
    answer:
      'No. Anyone with your Share Link can view and download your photos, videos, or files in their browser without signing up. On Pro, you can add a passcode or set links to delete after one download.',
  },
  {
    value: 'auto-save',
    question: 'How does Desktop Folder Auto-Save work without an app?',
    answer:
      'In Chrome or Edge on Windows or Mac, pick any folder on your computer. Whenever you drop a file from your phone, Lyga saves a copy straight into that folder automatically, with optional HEIC to JPG conversion.',
  },
  {
    value: 'wifi',
    question: 'Do my devices need to be on the same Wi-Fi?',
    answer:
      'No. Send files over cellular data or different networks, even while your computer is asleep at home. Everything syncs as soon as you open Lyga.',
  },
  {
    value: 'quality',
    question: 'Will it shrink my photos or ruin 4K video quality?',
    answer:
      'Never. Every photo, 4K video, and file arrives in its exact original size and resolution. Need a JPG instead of an iPhone HEIC photo on Windows? Pro converts it in one click.',
  },
  {
    value: 'expiry',
    question: `What happens to my files after ${PLANS.free.expiryLabel} on the Free plan?`,
    answer: `Uploaded files are removed after ${PLANS.free.expiryLabel}, while your text notes and links stay. ${PLANS.pro.shortName} gives you ${PLANS.pro.maxStorageLabel} of storage that never expires.`,
  },
  {
    value: 'billing',
    question: 'Do I need a card to start, and can I cancel Pro anytime?',
    answer: `No card is needed for ${PLANS.free.shortName}. If you upgrade to ${PLANS.pro.shortName}, your ${PLANS.pro.priceLabel}/month Founder Rate is locked in and you can cancel in one click from account settings with no lock-in.`,
  },
  {
    value: 'browsers',
    question: 'Why does another browser on the same computer count as a new device?',
    answer:
      'Each browser keeps its own private lock on your files for safety. That way, you can remove one browser anytime without signing out of your others.',
  },
];

export interface GuideScreenshot {
  src: string;
  alt: string;
  caption?: string;
}

export interface GuideStep {
  title: string;
  detail: string;
  screenshot: GuideScreenshot;
}

export interface GuideComparisonRow {
  feature: string;
  alternative: string;
  lyga: string;
}

export interface SeoGuide {
  slug: string;
  kind: 'guide' | 'compare';
  category: string;
  shortTitle: string;
  title: string;
  metaTitle: string;
  metaDescription: string;
  quickAnswer: string;
  readTime: string;
  updatedAt: string;
  heroScreenshot: GuideScreenshot;
  steps: GuideStep[];
  keyPointsHeading: string;
  keyPoints: string[];
  comparison?: {
    alternativeLabel: string;
    rows: GuideComparisonRow[];
  };
  faqs: { question: string; answer: string }[];
  relatedSlugs: string[];
}

export const SEO_GUIDES: readonly SeoGuide[] = [
  {
    slug: 'send-files-phone-to-pc',
    kind: 'guide',
    category: 'Files & Docs',
    shortTitle: 'Files: Phone to Computer',
    title: 'How to send any file between your phone and computer',
    metaTitle: 'Send Files, PDFs & ZIPs Between Phone and Computer',
    metaDescription:
      'Move PDFs, ZIP folders, documents, links, and large files between your phone and Windows or Mac browser without installing a desktop app.',
    quickAnswer:
      'Open Lyga in your computer browser, scan the QR code with your phone, and drop any file. Your PDFs, ZIPs, documents, and links show up right away in one private feed you can search later.',
    readTime: '2 min read',
    updatedAt: SEO_LAST_MODIFIED,
    heroScreenshot: {
      src: '/screenshots/workspace-feed.png',
      alt: 'Lyga workspace showing a link sent to the feed and the QR code to pair a phone',
      caption: 'Send notes, links, PDFs, ZIPs, or media from one screen and open them on the other.',
    },
    steps: [
      {
        title: 'Open Lyga on your computer',
        detail: 'Go to app.uselyga.com in Chrome, Edge, Firefox, or Safari. No desktop app to install.',
        screenshot: {
          src: '/screenshots/workspace-feed.png',
          alt: 'Lyga workspace right rail showing the live QR code to scan with your phone camera',
        },
      },
      {
        title: 'Scan the QR code with your phone',
        detail: 'Point your phone camera at the screen to link your phone and computer.',
        screenshot: {
          src: '/screenshots/dual-device-demo.png',
          alt: 'Phone and desktop browser paired and showing synced files and notes',
        },
      },
      {
        title: 'Drop any file, link, or note',
        detail: 'Pick a PDF, ZIP, doc, or photo. Lyga sorts it into Files, Media, Links, or Code.',
        screenshot: {
          src: '/videos/folder-sync-poster.jpg',
          alt: 'Files saved directly into a chosen folder on your computer',
        },
      },
    ],
    keyPointsHeading: 'Why this beats emailing yourself',
    keyPoints: [
      `Send files up to ${PLANS.free.maxFileLabel} free or ${PLANS.pro.maxFileLabel} on Pro, instead of hitting 25 MB email limits.`,
      'Works on any phone and any computer (iPhone, Android, Windows, Mac, Linux).',
      'Everything is encrypted in your browser before upload, so only your paired devices can open it.',
    ],
    comparison: {
      alternativeLabel: 'Emailing yourself',
      rows: [
        { feature: 'Max file size', alternative: '25 MB', lyga: `${PLANS.free.maxFileLabel} free · ${PLANS.pro.maxFileLabel} Pro` },
        { feature: 'Finding old files', alternative: 'Buried in your inbox', lyga: 'Sorted by Files, Media, Links, Code' },
        { feature: 'Auto-save to PC folder', alternative: 'Download one by one', lyga: 'Optional Folder Auto-Save (Pro)' },
        { feature: 'Privacy', alternative: 'Stored unencrypted', lyga: 'Encrypted in your browser' },
      ],
    },
    faqs: [
      {
        question: 'What file types can I send with Lyga?',
        answer:
          'Any file type works: PDFs, ZIP archives, Word or Excel docs, audio files, RAW photos, 4K videos, code snippets, and links.',
      },
      {
        question: 'How long do uploaded files stay available?',
        answer: `Files stay for ${PLANS.free.expiryLabel} on Starter Free (text notes and links stay). Pro keeps up to ${PLANS.pro.maxStorageLabel} with no expiry.`,
      },
    ],
    relatedSlugs: [
      'send-4k-video-iphone-to-windows',
      'encrypted-share-links-for-clients',
      'convert-iphone-heic-to-jpg-on-windows',
    ],
  },
  {
    slug: 'send-4k-video-iphone-to-windows',
    kind: 'guide',
    category: '4K Video',
    shortTitle: '4K Video: iPhone to Windows',
    title: 'Send 4K video from iPhone to Windows without losing quality',
    metaTitle: 'Send 4K Video from iPhone to Windows Full Quality',
    metaDescription:
      'Move full-resolution 4K .MOV videos from iPhone to Windows PC in a browser. Scan a QR code and drop files up to 5 GB without compression.',
    quickAnswer:
      'Open Lyga in Chrome or Edge on Windows, scan the QR code with your iPhone, and drop your 4K .MOV clip. Your video arrives at full original resolution, up to 250 MB free or 5 GB per file on Pro.',
    readTime: '2 min read',
    updatedAt: SEO_LAST_MODIFIED,
    heroScreenshot: {
      src: '/screenshots/dual-device-demo.png',
      alt: 'Lyga showing an iPhone and Windows browser synced with a 1.40 GB 4K .MOV video',
      caption: 'IMG_4092.MOV (1.40 GB) sent from iPhone to Windows at full quality.',
    },
    steps: [
      {
        title: 'Open Lyga and scan the QR code',
        detail: 'Open Lyga on your Windows PC, then point your iPhone camera at the QR code.',
        screenshot: {
          src: '/screenshots/workspace-feed.png',
          alt: 'Lyga workspace right rail showing the live QR code to scan with your phone camera',
        },
      },
      {
        title: 'Pick your 4K video',
        detail: 'Choose the .MOV clip from your iPhone Photos app and tap Send.',
        screenshot: {
          src: '/screenshots/dual-device-demo.png',
          alt: 'iPhone and Windows browser showing IMG_4092.MOV transferred at full 1.40 GB size',
        },
      },
      {
        title: 'Save it to your PC',
        detail: 'Click Download on Windows, or turn on Folder Auto-Save on Pro so it saves to a folder on its own.',
        screenshot: {
          src: '/videos/folder-sync-poster.jpg',
          alt: 'Lyga Desktop Folder Auto-Save writing 4K_Clip_09.MOV directly to C:\\Users\\Alex\\Lyga',
        },
      },
    ],
    keyPointsHeading: 'Why people use Lyga instead of cables or chat apps',
    keyPoints: [
      'Your .MOV file arrives at the exact same resolution and frame rate you shot.',
      `Send up to ${PLANS.free.maxFileLabel} free (${PLANS.free.expiryLabel} retention) or ${PLANS.pro.maxFileLabel} per file on Pro (${PLANS.pro.priceLabel}/mo).`,
      'Works over 5G or different Wi-Fi networks, even if your PC is asleep.',
    ],
    comparison: {
      alternativeLabel: 'WhatsApp / Email',
      rows: [
        { feature: 'Max file size', alternative: '16–25 MB', lyga: `${PLANS.free.maxFileLabel} free · ${PLANS.pro.maxFileLabel} Pro` },
        { feature: '4K video quality', alternative: 'Heavily compressed', lyga: '100% original .MOV / .MP4' },
        { feature: 'Windows app required', alternative: 'Often needed', lyga: 'Runs in any browser' },
        { feature: 'Works if PC is asleep', alternative: 'Yes', lyga: 'Yes, waits in encrypted vault' },
      ],
    },
    faqs: [
      {
        question: 'Does Lyga compress my iPhone 4K .MOV files?',
        answer:
          'No. Lyga sends the exact original file, so resolution, frame rate, and HDR stay untouched.',
      },
      {
        question: 'Do I need to install an app on my Windows PC?',
        answer:
          'No. Open Lyga in Chrome, Edge, or Firefox and scan the QR code.',
      },
    ],
    relatedSlugs: [
      'send-files-phone-to-pc',
      'convert-iphone-heic-to-jpg-on-windows',
      'airdrop-alternative-iphone-windows',
    ],
  },
  {
    slug: 'convert-iphone-heic-to-jpg-on-windows',
    kind: 'guide',
    category: 'Photos & HEIC',
    shortTitle: 'iPhone HEIC to JPG on Windows',
    title: 'Move and convert iPhone HEIC photos to JPG on Windows',
    metaTitle: 'Move & Convert iPhone HEIC Photos to JPG on Windows',
    metaDescription:
      'Transfer iPhone HEIC photos to Windows at full resolution and convert them to JPG right in your browser in one click.',
    quickAnswer:
      'Drop iPhone .HEIC photos into Lyga to move them to Windows at full size. On Pro, click "Save as JPG" or turn on Auto HEIC to JPG in Folder Auto-Save to convert them right inside your browser.',
    readTime: '2 min read',
    updatedAt: SEO_LAST_MODIFIED,
    heroScreenshot: {
      src: '/videos/heic-to-jpg-poster.jpg',
      alt: 'Lyga converting IMG_4821.HEIC to IMG_4821.jpg locally in the browser',
      caption: 'IMG_4821.jpg (4032 x 3024) converted inside your browser without uploading your unencrypted photo.',
    },
    steps: [
      {
        title: 'Pair your iPhone via QR',
        detail: 'Open Lyga on Windows and scan the QR code with your iPhone.',
        screenshot: {
          src: '/screenshots/workspace-feed.png',
          alt: 'Lyga workspace right rail with QR pairing code',
        },
      },
      {
        title: 'Drop your .HEIC photos',
        detail: 'Send original .HEIC shots from your iPhone camera roll at full size.',
        screenshot: {
          src: '/screenshots/dual-device-demo.png',
          alt: 'Lyga feed showing IMG_4091.HEIC transferred from iPhone to desktop browser',
        },
      },
      {
        title: 'Save as JPG in one click',
        detail: 'Click Save as JPG, convert during ZIP export, or enable Auto HEIC to JPG on Pro.',
        screenshot: {
          src: '/videos/heic-to-jpg-poster.jpg',
          alt: 'Lyga HEIC to JPG local browser conversion result',
        },
      },
    ],
    keyPointsHeading: 'Why converting in your browser is safer',
    keyPoints: [
      'Your photos never go to a random online converter website.',
      'Your original .HEIC file stays in your feed alongside any JPG you save.',
      'Auto HEIC to JPG saves ready-to-open .jpg files straight to your Windows folder.',
    ],
    faqs: [
      {
        question: 'Does HEIC to JPG conversion happen on Lyga servers?',
        answer:
          'No. Lyga converts HEIC photos inside your browser after decrypting them on your computer.',
      },
      {
        question: 'Does converting to JPG delete the original HEIC file?',
        answer:
          'No. Your original .HEIC stays in your feed; JPG conversion only applies when you download or export.',
      },
    ],
    relatedSlugs: [
      'send-files-phone-to-pc',
      'send-4k-video-iphone-to-windows',
      'airdrop-alternative-iphone-windows',
    ],
  },
  {
    slug: 'encrypted-share-links-for-clients',
    kind: 'guide',
    category: 'Share Links',
    shortTitle: 'Expiring Share Links',
    title: 'Send large files to anyone with an expiring link',
    metaTitle: 'Send Large Files with Expiring Encrypted Share Links',
    metaDescription:
      'Share PDFs, ZIPs, photos, or 4K videos via encrypted links with expiry timers, optional passcodes, and burn-after-download limits.',
    quickAnswer:
      'Pick any file or up to 50 items in Lyga and click Share link. The decryption key stays in the #key= part of the URL, so anyone you send it to can download in their browser without signing up.',
    readTime: '2 min read',
    updatedAt: SEO_LAST_MODIFIED,
    heroScreenshot: {
      src: '/videos/shared-links-poster.jpg',
      alt: 'Lyga Share Link modal showing a #key= URL that recipients open without an account',
      caption: 'The decryption key stays in #key= and never touches Lyga servers.',
    },
    steps: [
      {
        title: 'Pick a file or album',
        detail: 'Choose one file on Free (up to 250 MB) or up to 50 files on Pro.',
        screenshot: {
          src: '/screenshots/dual-device-demo.png',
          alt: 'Lyga workspace with Share link action bar and media items',
        },
      },
      {
        title: 'Set an expiry or passcode',
        detail: 'Pick 24h, 7d, or never, and add a passcode or burn-after-1 limit on Pro.',
        screenshot: {
          src: '/videos/shared-links-poster.jpg',
          alt: 'Encrypted Share Link dialog with #key= URL fragment copied',
        },
      },
      {
        title: 'Send the link',
        detail: 'People open it in any browser to preview or download a .zip with no account needed.',
        screenshot: {
          src: '/videos/overview-poster.jpg',
          alt: 'Lyga feed showing encrypted files ready for download',
        },
      },
    ],
    keyPointsHeading: 'Share big files without making people sign up',
    keyPoints: [
      'Starter Free includes 1 active 24-hour single-file Share Link.',
      'Pro unlocks unlimited links, 50-item Share Albums, passcodes, and Burn-After-Download.',
      'Revoke any Share Link in one click from your workspace right rail.',
    ],
    faqs: [
      {
        question: 'Do people need a Lyga account to open a Share Link?',
        answer:
          'No. Anyone with the link can preview and download files in their browser without creating an account.',
      },
      {
        question: 'What happens when a Burn-After-Download link is used?',
        answer:
          'Once someone downloads it, the link stops working right away for anyone else.',
      },
    ],
    relatedSlugs: [
      'how-end-to-end-encryption-works',
      'send-files-phone-to-pc',
      'send-4k-video-iphone-to-windows',
    ],
  },
  {
    slug: 'how-end-to-end-encryption-works',
    kind: 'guide',
    category: 'Security & Privacy',
    shortTitle: 'How Encryption Works',
    title: 'How end-to-end encryption works in plain English',
    metaTitle: 'How End-to-End Encryption Works in Your Browser',
    metaDescription:
      'A plain-English guide to how Lyga locks your photos, videos, and filenames on your own device before upload so nobody else can read them.',
    quickAnswer:
      'Think of your browser as locking each file inside a box before it leaves your phone or computer. You keep the key on your device and in the #wmk= part of your link, so Lyga servers only store scrambled data they cannot open.',
    readTime: '2 min read',
    updatedAt: SEO_LAST_MODIFIED,
    heroScreenshot: {
      src: '/screenshots/workspace-feed.png',
      alt: 'Lyga workspace showing encrypted feed items ready to sync between devices',
      caption: 'Files are locked inside your browser before they ever reach Lyga storage.',
    },
    steps: [
      {
        title: 'Your browser locks the file first',
        detail:
          'Before an upload starts, your browser scrambles the file, filename, and preview using AES-256-GCM.',
        screenshot: {
          src: '/screenshots/workspace-feed.png',
          alt: 'Lyga workspace showing encrypted feed items ready to sync between devices',
        },
      },
      {
        title: 'The key stays in the # link',
        detail:
          'Your Workspace Master Key sits after #wmk= in the web address. Browsers never send the # part of a URL to servers.',
        screenshot: {
          src: '/videos/shared-links-poster.jpg',
          alt: 'Encrypted Lyga link with the local # key fragment',
        },
      },
      {
        title: 'Your paired devices unlock the feed',
        detail:
          'When you scan the QR code on another device, your phone passes the key over an encrypted channel so only your devices can open the files.',
        screenshot: {
          src: '/screenshots/dual-device-demo.png',
          alt: 'Phone and desktop browser paired and showing unlocked media and notes',
        },
      },
    ],
    keyPointsHeading: 'What this means for your privacy',
    keyPoints: [
      'Lyga cannot read your photos, 4K videos, filenames, links, or notes.',
      'Your #wmk= and #key= URL fragments are stripped out of error logs and analytics.',
      'Every file uses a unique subkey derived on your device, at full original resolution.',
    ],
    faqs: [
      {
        question: 'Can Lyga see my files or reset my key?',
        answer:
          'No. Because your key never leaves your devices, Lyga cannot open your files or email you a reset if you lose every copy of your key.',
      },
      {
        question: 'Does encryption shrink my photos or 4K videos?',
        answer:
          'No. Encryption scrambles the exact original bytes and unlocks them back into the exact same file on your other device.',
      },
    ],
    relatedSlugs: [
      'safe-transfers-on-shared-computers',
      'back-up-your-encryption-key',
      'encrypted-share-links-for-clients',
    ],
  },
  {
    slug: 'safe-transfers-on-shared-computers',
    kind: 'guide',
    category: 'Security & Privacy',
    shortTitle: 'Shared Computer Safety',
    title: 'How to use Lyga safely on a shared or work computer',
    metaTitle: 'How to Send Files Safely on a Shared Computer',
    metaDescription:
      'Use Shared Device mode on a work, library, or hotel computer so your encryption keys wipe automatically when you sign out or close the tab.',
    quickAnswer:
      'Turn on Shared Device mode before signing in on someone else’s computer. Lyga keeps your encryption key in temporary tab memory instead of saving it to the browser, so signing out clears your access completely.',
    readTime: '2 min read',
    updatedAt: SEO_LAST_MODIFIED,
    heroScreenshot: {
      src: '/screenshots/workspace-feed.png',
      alt: 'Lyga browser workspace on a computer ready for quick file pickup',
      caption: 'Pick up a file on any computer without leaving your private keys behind.',
    },
    steps: [
      {
        title: 'Turn on Shared Device mode at sign-in',
        detail:
          'Tick Shared Device mode before you scan the QR code or sign in on a work, school, or hotel PC.',
        screenshot: {
          src: '/screenshots/workspace-feed.png',
          alt: 'Lyga sign-in screen and workspace right rail on desktop',
        },
      },
      {
        title: 'Grab or drop what you need',
        detail:
          'Download your PDFs, photos, or links in the browser tab just like on your own computer.',
        screenshot: {
          src: '/screenshots/dual-device-demo.png',
          alt: 'Phone and computer synced for a quick cross-device file transfer',
        },
      },
      {
        title: 'Sign out when you finish',
        detail:
          'Signing out wipes the temporary session key and device label from that browser right away.',
        screenshot: {
          src: '/videos/overview-poster.jpg',
          alt: 'Lyga workspace feed overview after signing out safely',
        },
      },
    ],
    keyPointsHeading: 'Why Shared Device mode protects you',
    keyPoints: [
      'On your personal computer, Lyga saves your key in browser storage (IndexedDB) so you stay unlocked.',
      'In Shared Device mode, your key stays in temporary sessionStorage and clears on sign-out.',
      'Each browser counts as its own paired device, so you can also revoke a forgotten computer from your phone.',
    ],
    faqs: [
      {
        question: 'What if I forget to sign out on a shared PC?',
        answer:
          'Open Lyga on your phone, open the paired devices list, and remove that browser. Also delete any files you downloaded to the shared Downloads folder.',
      },
      {
        question: 'Why does a second browser on the same PC show up as another device?',
        answer:
          'Each browser keeps its own separate local key storage, which lets you sign out or remove one browser without affecting the others.',
      },
    ],
    relatedSlugs: [
      'how-end-to-end-encryption-works',
      'back-up-your-encryption-key',
      'send-files-phone-to-pc',
    ],
  },
  {
    slug: 'back-up-your-encryption-key',
    kind: 'guide',
    category: 'Security & Privacy',
    shortTitle: 'Back Up Your Key',
    title: 'How to back up your encryption key and avoid lockouts',
    metaTitle: 'How to Back Up Your Lyga Encryption Key Safely',
    metaDescription:
      'Learn how Lyga recovery passphrases and backup links protect your encrypted files if you clear browser data, switch phones, or lose a device.',
    quickAnswer:
      'Because Lyga never stores your raw encryption key, wiping browser data on your only device would lock out older encrypted items. Set a recovery passphrase or save your backup link in a password manager so you can unlock your feed on any new browser.',
    readTime: '2 min read',
    updatedAt: SEO_LAST_MODIFIED,
    heroScreenshot: {
      src: '/screenshots/dual-device-demo.png',
      alt: 'Phone and desktop paired in Lyga so both hold a local copy of the workspace key',
      caption: 'Keeping two paired devices or a recovery passphrase protects you from browser resets.',
    },
    steps: [
      {
        title: 'Pair a second device',
        detail:
          'Link both your phone and computer so each device holds its own local copy of your workspace key.',
        screenshot: {
          src: '/screenshots/dual-device-demo.png',
          alt: 'Phone and laptop paired together in Lyga',
        },
      },
      {
        title: 'Save a recovery passphrase or backup link',
        detail:
          'Set a recovery passphrase in account settings or store your backup recovery link inside a password manager.',
        screenshot: {
          src: '/videos/shared-links-poster.jpg',
          alt: 'Lyga encrypted link modal for saving a backup key safely',
        },
      },
      {
        title: 'Unlock on a new device anytime',
        detail:
          'When you sign in on a new phone or browser, enter your recovery passphrase or paste the backup link to unlock your feed.',
        screenshot: {
          src: '/screenshots/workspace-feed.png',
          alt: 'Unlocked Lyga workspace feed after restoring access',
        },
      },
    ],
    keyPointsHeading: 'Simple habits to never lose access',
    keyPoints: [
      'Clearing browser site data deletes local IndexedDB keys, so keep a recovery passphrase or second device paired.',
      'Scanning the login QR code transfers your key directly from your phone, encrypted with a one-time QR key.',
      'Store your recovery passphrase in a password manager rather than in an unencrypted note.',
    ],
    faqs: [
      {
        question: 'What happens if I clear my browser cookies and site data?',
        answer:
          'If you have another paired device (like your phone) or a recovery passphrase, you can unlock your workspace again in seconds. Without any copy of the key, old encrypted items cannot be decrypted.',
      },
      {
        question: 'Is scanning the QR code safe on public Wi-Fi?',
        answer:
          'Yes. Your phone encrypts your workspace key with a one-time secret inside the QR code before sending it, so nobody watching the network can read it.',
      },
    ],
    relatedSlugs: [
      'how-end-to-end-encryption-works',
      'safe-transfers-on-shared-computers',
      'encrypted-share-links-for-clients',
    ],
  },
  {
    slug: 'encrypted-file-transfer-no-install',
    kind: 'guide',
    category: 'Encrypted Transfer',
    shortTitle: 'Encrypted File Transfer',
    title: 'How to send encrypted files with no app to install',
    metaTitle: 'Encrypted File Transfer Between Phone and PC (No Install)',
    metaDescription:
      'Send encrypted files between iPhone, Android, Windows, and Mac right in your browser. Keep full 4K video quality with no desktop app to install.',
    quickAnswer:
      'Open Lyga in any browser on your computer, scan the QR code with your phone, and drop files up to 5 GB. Your browser locks each file before it leaves your device, and the key stays with you so nobody else can read it.',
    readTime: '2 min read',
    updatedAt: SEO_LAST_MODIFIED,
    heroScreenshot: {
      src: '/screenshots/workspace-feed.png',
      alt: 'Lyga encrypted file transfer workspace in a desktop browser with QR pairing',
      caption: 'Nothing to install. Pair your phone and computer in seconds from any browser.',
    },
    steps: [
      {
        title: 'Open Lyga in your browser and scan the QR code',
        detail: 'Go to app.uselyga.com on Windows, Mac, or Linux and scan the QR code from your phone. There is no desktop program to download.',
        screenshot: {
          src: '/screenshots/workspace-feed.png',
          alt: 'Desktop browser showing Lyga QR code for instant encrypted pairing',
        },
      },
      {
        title: 'Drop full-size files from your phone or PC',
        detail: 'Your browser encrypts every 4K video, photo, PDF, or note on your device before uploading it.',
        screenshot: {
          src: '/screenshots/dual-device-demo.png',
          alt: 'Phone and computer synced with encrypted 4K video and file transfers',
        },
      },
      {
        title: 'Save to your computer or share a link',
        detail: 'Download files straight to your PC (or auto-save to a folder on Pro), or create a private link that expires after someone downloads it.',
        screenshot: {
          src: '/videos/shared-links-poster.jpg',
          alt: 'Lyga encrypted Share Link modal with #key= fragment',
        },
      },
    ],
    keyPointsHeading: 'Why browser-based encrypted transfer is easier',
    keyPoints: [
      'Works on locked-down work computers, Mac, Windows, Linux, iPhone, and Android without installing anything.',
      'Your encryption keys stay in your browser and never get sent to our servers, so we cannot see your files.',
      `Free up to ${PLANS.free.maxFileLabel} per file (files expire after ${PLANS.free.expiryLabel}). Pro gives you ${PLANS.pro.maxFileLabel} per file and ${PLANS.pro.maxStorageLabel} that never expires.`,
    ],
    faqs: [
      {
        question: 'Does encryption shrink or compress my videos and photos?',
        answer:
          'No. Your 4K videos and photos arrive in their exact original quality.',
      },
      {
        question: 'Do both devices need to be on the same Wi-Fi?',
        answer:
          'No. You can send files over mobile data or different networks, even if your computer is turned off at the time.',
      },
    ],
    relatedSlugs: [
      'send-files-phone-to-pc',
      'how-end-to-end-encryption-works',
      'lyga-vs-wetransfer',
    ],
  },
];

export const SEO_COMPARISONS: readonly SeoGuide[] = [
  {
    slug: 'airdrop-alternative-iphone-windows',
    kind: 'compare',
    category: 'vs. AirDrop',
    shortTitle: 'AirDrop Alternative for Windows',
    title: 'The AirDrop alternative for iPhone and Windows PCs',
    metaTitle: 'Best AirDrop Alternative for iPhone and Windows PC',
    metaDescription:
      'Send full-resolution photos, 4K videos, links, and code snippets between iPhone and Windows across any network with Lyga.',
    quickAnswer:
      'Lyga pairs your iPhone and Windows browser with one QR scan. Unlike local AirDrop clones, transfers work across cellular and different Wi-Fi networks, even when your PC is asleep.',
    readTime: '2 min read',
    updatedAt: SEO_LAST_MODIFIED,
    heroScreenshot: {
      src: '/screenshots/dual-device-demo.png',
      alt: 'Lyga workspace showing an iPhone and Windows browser synced with an encrypted file transfer',
      caption: 'Your iPhone and Windows browser share one encrypted feed with #wmk= keys kept on your devices.',
    },
    steps: [
      {
        title: 'Open Lyga in any browser',
        detail: 'Works on Windows, Mac, Linux, iPhone, and Android with nothing to install.',
        screenshot: {
          src: '/screenshots/workspace-feed.png',
          alt: 'Lyga web workspace open in Chrome on Windows with QR pairing card',
        },
      },
      {
        title: 'Pair once via QR code',
        detail: 'Your Workspace Master Key stays in your browser and never touches our servers.',
        screenshot: {
          src: '/screenshots/dual-device-demo.png',
          alt: 'Paired iPhone and desktop browser syncing full-size files',
        },
      },
      {
        title: 'Auto-save to a Windows folder',
        detail: 'Turn on Folder Auto-Save on Pro so incoming phone drops land straight on disk.',
        screenshot: {
          src: '/videos/folder-sync-poster.jpg',
          alt: 'Desktop Folder Auto-Save saving incoming phone files to Windows',
        },
      },
    ],
    keyPointsHeading: 'Built for the iPhone + Windows gap',
    keyPoints: [
      'Works on office Wi-Fi, 5G, and VPNs where mDNS local discovery fails.',
      'Desktop Folder Auto-Save drops incoming phone files straight into a chosen Windows folder.',
      `Free for up to ${PLANS.free.maxDevices} devices (${PLANS.free.maxFileLabel}/file), or ${PLANS.pro.maxDevices} devices and ${PLANS.pro.maxStorageLabel} on Pro.`,
    ],
    comparison: {
      alternativeLabel: 'Local AirDrop clones',
      rows: [
        { feature: 'Different Wi-Fi / 5G', alternative: 'Fails or blocked', lyga: 'Works anywhere' },
        { feature: 'Receiving PC asleep', alternative: 'Transfer fails', lyga: 'Held in encrypted buffer' },
        { feature: 'Links & code history', alternative: 'None', lyga: 'Searchable timeline' },
        { feature: 'Desktop installer', alternative: 'Usually required', lyga: 'Browser-based' },
      ],
    },
    faqs: [
      {
        question: 'Does Lyga also work between Android and Mac or Linux?',
        answer:
          'Yes. Lyga runs in any modern browser on iPhone, Android, Windows, macOS, and Linux.',
      },
      {
        question: 'How many devices can I pair?',
        answer: `Starter Free supports ${PLANS.free.maxDevices} paired devices, and Pro supports up to ${PLANS.pro.maxDevices} devices.`,
      },
    ],
    relatedSlugs: [
      'lyga-vs-localsend-and-pairdrop',
      'send-4k-video-iphone-to-windows',
      'convert-iphone-heic-to-jpg-on-windows',
    ],
  },
  {
    slug: 'send-large-files-without-whatsapp-compression',
    kind: 'compare',
    category: 'vs. Messaging Apps',
    shortTitle: 'Stop Messaging Yourself',
    title: 'Send full-size photos and videos without WhatsApp compression',
    metaTitle: 'Send Photos & Videos Without WhatsApp Compression',
    metaDescription:
      'Stop losing photo and video quality by messaging yourself on WhatsApp. Use an encrypted personal feed that keeps 100% original resolution.',
    quickAnswer:
      'Messaging yourself on WhatsApp shrinks photos, lowers video bitrate, and buries links under old chats. Lyga gives you the same fast DM habit in a dedicated feed that keeps every file at 100% original quality.',
    readTime: '2 min read',
    updatedAt: SEO_LAST_MODIFIED,
    heroScreenshot: {
      src: '/videos/overview-poster.jpg',
      alt: 'Lyga personal DM feed showing Studio_Shot.HEIC and IMG_4092.MOV sent from phone',
      caption: 'A clean personal feed for full-res photos, 4K clips, links, and code snippets.',
    },
    steps: [
      {
        title: 'Keep the DM-yourself speed',
        detail: 'Drop a note, URL, photo, or 4K clip from your phone in two taps.',
        screenshot: {
          src: '/screenshots/workspace-feed.png',
          alt: 'Lyga composer and feed showing instant link and note drops',
        },
      },
      {
        title: 'Preserve every pixel',
        detail: 'Photos and videos arrive in their exact original size and format.',
        screenshot: {
          src: '/videos/overview-poster.jpg',
          alt: 'Full-resolution Studio_Shot.HEIC and IMG_4092.MOV in Lyga feed',
        },
      },
      {
        title: 'Filter & share cleanly',
        detail: 'Filter by Media, Links, Code, or Files, or create a 1-click Share Link.',
        screenshot: {
          src: '/screenshots/dual-device-demo.png',
          alt: 'Lyga tabs filtering Notes, Media, Links, and Files across devices',
        },
      },
    ],
    keyPointsHeading: 'What changes when you switch from self-chats',
    keyPoints: [
      `Send files up to ${PLANS.free.maxFileLabel} free or ${PLANS.pro.maxFileLabel} on Pro instead of hitting 16–25 MB caps.`,
      'Encrypted on your device with AES-256-GCM before upload.',
      'Turn any item into a public Share Link in one click when a client needs it.',
    ],
    comparison: {
      alternativeLabel: 'WhatsApp "Message Yourself"',
      rows: [
        { feature: 'Photo & video quality', alternative: 'Compressed by default', lyga: '100% original resolution' },
        { feature: 'File size limit', alternative: '16–25 MB caps', lyga: `${PLANS.free.maxFileLabel} free · ${PLANS.pro.maxFileLabel} Pro` },
        { feature: 'Organization', alternative: 'Single chat log', lyga: 'Auto-sorted tabs & search' },
        { feature: 'Client sharing', alternative: 'Forward or re-upload', lyga: '1-click encrypted Share Link' },
      ],
    },
    faqs: [
      {
        question: 'Can I still send quick links and code snippets like a chat?',
        answer:
          'Yes. Text notes, URLs, and code snippets are unlimited on both Free and Pro plans.',
      },
      {
        question: 'Do I need a credit card to start?',
        answer: `No. Starter Free is ${PLANS.free.priceLabel}/mo with ${PLANS.free.maxFileLabel} per file and ${PLANS.free.maxStorageLabel} active storage.`,
      },
    ],
    relatedSlugs: [
      'airdrop-alternative-iphone-windows',
      'send-4k-video-iphone-to-windows',
      'encrypted-share-links-for-clients',
    ],
  },
  {
    slug: 'lyga-vs-localsend-and-pairdrop',
    kind: 'compare',
    category: 'vs. Local Wi-Fi Tools',
    shortTitle: 'Lyga vs. LocalSend & PairDrop',
    title: 'Lyga vs. LocalSend & PairDrop: Any network vs. same Wi-Fi',
    metaTitle: 'Lyga vs LocalSend & PairDrop — Which Fits Your Setup?',
    metaDescription:
      'Compare Lyga, LocalSend, and PairDrop for phone-to-PC transfers. See how an encrypted cloud buffer works across networks and asleep laptops.',
    quickAnswer:
      'LocalSend and PairDrop work well when both devices sit awake on the same home Wi-Fi. Lyga works across cellular, office Wi-Fi, and VPNs, even when your receiving computer is asleep.',
    readTime: '2 min read',
    updatedAt: SEO_LAST_MODIFIED,
    heroScreenshot: {
      src: '/screenshots/dual-device-demo.png',
      alt: 'Lyga cross-device workspace syncing files between iPhone and Windows PC',
      caption: 'Send from your phone on 5G and pick it up on your laptop whenever you open it.',
    },
    steps: [
      {
        title: 'Send from anywhere',
        detail: 'Drop a file over 5G on the train or from restricted office Wi-Fi.',
        screenshot: {
          src: '/screenshots/workspace-feed.png',
          alt: 'Lyga workspace syncing over any network without LAN discovery',
        },
      },
      {
        title: 'Encrypted while your PC sleeps',
        detail: 'Files wait in an AES-256-GCM encrypted buffer until your PC wakes up.',
        screenshot: {
          src: '/screenshots/dual-device-demo.png',
          alt: 'iPhone and desktop browser showing synced encrypted media',
        },
      },
      {
        title: 'Share externally in 1 click',
        detail: 'Generate an expiring #key= Share Link for clients without re-uploading.',
        screenshot: {
          src: '/videos/shared-links-poster.jpg',
          alt: 'Lyga Share Link modal with #key= URL fragment',
        },
      },
    ],
    keyPointsHeading: 'When to pick Lyga over LAN-only tools',
    keyPoints: [
      'Your phone is on 5G and your desktop is on wired Ethernet or a different subnet.',
      'You want to send files while your laptop is closed in your bag.',
      'You need expiring encrypted Share Links for clients without re-uploading.',
    ],
    comparison: {
      alternativeLabel: 'LocalSend / PairDrop',
      rows: [
        { feature: 'Same Wi-Fi required', alternative: 'Yes (LAN / mDNS)', lyga: 'Works over any network' },
        { feature: 'Send while PC is asleep', alternative: 'Fails', lyga: 'Syncs when you open Lyga' },
        { feature: 'Link & note timeline', alternative: 'None', lyga: 'Searchable encrypted feed' },
        { feature: 'Public client links', alternative: 'None', lyga: 'Encrypted #key= Share Links' },
      ],
    },
    faqs: [
      {
        question: 'Can Lyga read my files while they wait in the cloud buffer?',
        answer:
          'No. Files and metadata are encrypted in your browser with AES-256-GCM before upload.',
      },
      {
        question: 'Can I use Lyga safely on a shared or work computer?',
        answer:
          'Yes. Turn on Shared Device mode at sign-in so encryption keys wipe automatically when you sign out.',
      },
    ],
    relatedSlugs: [
      'airdrop-alternative-iphone-windows',
      'send-large-files-without-whatsapp-compression',
      'lyga-vs-wetransfer',
    ],
  },
  {
    slug: 'lyga-vs-wetransfer',
    kind: 'compare',
    category: 'vs. WeTransfer',
    shortTitle: 'Lyga vs. WeTransfer',
    title: 'Lyga vs. WeTransfer: Personal feed vs. one-off links',
    metaTitle: 'Lyga vs WeTransfer — Personal Feed & Encrypted Links',
    metaDescription:
      'Compare Lyga and WeTransfer for moving files between your own devices and sharing with clients. Keep a searchable feed plus encrypted Share Links.',
    quickAnswer:
      'WeTransfer is built for one-off download links that expire. Lyga gives you both: a private feed to move files, links, and notes between your own phone and PC, plus encrypted Share Links when you want to send to someone else.',
    readTime: '2 min read',
    updatedAt: SEO_LAST_MODIFIED,
    heroScreenshot: {
      src: '/videos/shared-links-poster.jpg',
      alt: 'Lyga Share Link dialog showing an encrypted #key= link for clients',
      caption: 'Move files between your own devices, then share any item with a #key= link in one click.',
    },
    steps: [
      {
        title: 'Keep your own phone-to-PC feed',
        detail: 'Drop files, links, and notes between your phone and computer without creating a transfer link every time.',
        screenshot: {
          src: '/screenshots/dual-device-demo.png',
          alt: 'Lyga phone and desktop browser synced with files and notes',
        },
      },
      {
        title: 'Share with clients in one click',
        detail: 'Pick any file or up to 50 items and generate an encrypted #key= link with optional passcodes.',
        screenshot: {
          src: '/videos/shared-links-poster.jpg',
          alt: 'Lyga Create encrypted Drop Link modal',
        },
      },
      {
        title: 'Save straight to a PC folder',
        detail: 'Turn on Folder Auto-Save on Pro so incoming files from your phone save to disk automatically.',
        screenshot: {
          src: '/videos/folder-sync-poster.jpg',
          alt: 'Lyga Desktop Folder Auto-Save writing files to disk',
        },
      },
    ],
    keyPointsHeading: 'When Lyga fits better than WeTransfer',
    keyPoints: [
      'You want one place to send quick links, notes, and files between your own phone and PC.',
      `Pro is ${PLANS.pro.priceLabel}/mo Founder Rate (${PLANS.pro.yearlyTotalLabel}) for ${PLANS.pro.maxStorageLabel} permanent storage and ${PLANS.pro.maxFileLabel} files.`,
      'Files are encrypted in your browser before upload, with #wmk= and #key= keys kept off the server.',
    ],
    comparison: {
      alternativeLabel: 'WeTransfer',
      rows: [
        { feature: 'Personal phone-to-PC feed', alternative: 'No (one-off transfers)', lyga: 'Yes, searchable timeline' },
        { feature: 'Quick notes, links & code', alternative: 'Files only', lyga: 'Unlimited notes, links & code' },
        { feature: 'Encryption keys', alternative: 'Server-managed', lyga: 'Browser-side (#wmk= & #key=)' },
        { feature: 'Pro pricing', alternative: 'Higher monthly tier', lyga: `${PLANS.pro.priceLabel}/mo Founder (${PLANS.pro.yearlyTotalLabel})` },
      ],
    },
    faqs: [
      {
        question: 'Can I still send files to people who do not use Lyga?',
        answer:
          'Yes. Any Share Link opens in a normal browser with no signup required.',
      },
      {
        question: 'Can I password-protect or auto-expire shared links?',
        answer:
          'Yes. Free includes 1 active 24h link. Pro adds custom expiry, passcodes, and Burn-After-Download.',
      },
    ],
    relatedSlugs: [
      'encrypted-share-links-for-clients',
      'lyga-vs-blip',
      'send-files-phone-to-pc',
    ],
  },
  {
    slug: 'lyga-vs-blip',
    kind: 'compare',
    category: 'vs. Blip',
    shortTitle: 'Lyga vs. Blip',
    title: 'Lyga vs. Blip: Browser feed vs. installed transfer app',
    metaTitle: 'Lyga vs Blip — Browser Feed vs Installed Transfer App',
    metaDescription:
      'Compare Lyga and Blip for sending files between phone and computer. See why a browser-based encrypted timeline beats one-off app transfers.',
    quickAnswer:
      'Blip focuses on direct app-to-app file transfers and requires installing an app on each device. Lyga runs in any browser with a QR scan and keeps your files, links, and notes in one searchable feed.',
    readTime: '2 min read',
    updatedAt: SEO_LAST_MODIFIED,
    heroScreenshot: {
      src: '/screenshots/workspace-feed.png',
      alt: 'Lyga running in a Windows Chrome browser with a QR code to pair a phone',
      caption: 'No desktop app to install. Open Lyga in any browser and scan the QR code.',
    },
    steps: [
      {
        title: 'Skip the desktop installer',
        detail: 'Open Lyga in Chrome, Edge, Firefox, or Safari on any computer, even a work PC.',
        screenshot: {
          src: '/screenshots/workspace-feed.png',
          alt: 'Lyga web app open in browser with QR pairing code',
        },
      },
      {
        title: 'Keep links, code & files together',
        detail: 'Your drops stay in a searchable timeline sorted by Notes, Media, Links, and Files.',
        screenshot: {
          src: '/screenshots/dual-device-demo.png',
          alt: 'Lyga timeline showing notes, photos, and 4K video across phone and browser',
        },
      },
      {
        title: 'Convert HEIC & share links',
        detail: 'Save iPhone HEIC photos as JPG in one click or send expiring #key= links on Pro.',
        screenshot: {
          src: '/videos/heic-to-jpg-poster.jpg',
          alt: 'Lyga local browser HEIC to JPG conversion',
        },
      },
    ],
    keyPointsHeading: 'Where Lyga differs from Blip',
    keyPoints: [
      'Runs in any browser with no .exe or .dmg install needed on your computer.',
      'Keeps a persistent timeline of links, code snippets, notes, and files you can search later.',
      'Includes Shared Device mode for public or work computers so keys wipe on sign-out.',
    ],
    comparison: {
      alternativeLabel: 'Blip',
      rows: [
        { feature: 'Desktop install needed', alternative: 'Yes (native app)', lyga: 'No, runs in any browser' },
        { feature: 'Searchable link & note feed', alternative: 'No persistent chat feed', lyga: 'Yes, sorted by category' },
        { feature: 'Shared / work PC mode', alternative: 'Account install', lyga: 'Ephemeral Shared Device mode' },
        { feature: 'Built-in HEIC to JPG', alternative: 'Transfer only', lyga: '1-click local conversion (Pro)' },
      ],
    },
    faqs: [
      {
        question: 'Does Lyga work if I cannot install apps on my work computer?',
        answer:
          'Yes. Because Lyga runs in the browser, you only need Chrome, Edge, Firefox, or Safari.',
      },
      {
        question: 'Can Lyga still save files straight to a folder on my PC?',
        answer:
          'Yes. On Pro in Chrome or Edge, Desktop Folder Auto-Save writes incoming phone files directly to any folder you pick.',
      },
    ],
    relatedSlugs: [
      'airdrop-alternative-iphone-windows',
      'lyga-vs-wetransfer',
      'lyga-vs-localsend-and-pairdrop',
    ],
  },
  {
    slug: 'lyga-vs-send-anywhere',
    kind: 'compare',
    category: 'vs. Send Anywhere',
    shortTitle: 'Lyga vs. Send Anywhere',
    title: 'Lyga vs. Send Anywhere: One private feed vs. 6-digit codes',
    metaTitle: 'Lyga vs Send Anywhere — Private Feed vs 6-Digit Codes',
    metaDescription:
      'Compare Lyga and Send Anywhere for moving files between devices. Pair once with a QR code, keep your links and notes together, and skip desktop installs.',
    quickAnswer:
      'Send Anywhere asks for a new 6-digit code every time you send a file. Lyga pairs your phone and computer once with a QR code, giving you a private encrypted feed where your 4K videos, photos, links, and notes are always waiting.',
    readTime: '2 min read',
    updatedAt: SEO_LAST_MODIFIED,
    heroScreenshot: {
      src: '/screenshots/dual-device-demo.png',
      alt: 'Lyga phone and desktop browser synced with files, 4K video, and notes',
      caption: 'Pair once with a QR code instead of typing a new 6-digit code every time.',
    },
    steps: [
      {
        title: 'Pair once instead of typing 6-digit codes',
        detail: 'Scan the QR code once to link your phone and computer. Everything you drop after that shows up on both devices automatically.',
        screenshot: {
          src: '/screenshots/workspace-feed.png',
          alt: 'Lyga desktop workspace with QR pairing for phone-to-PC file transfer',
        },
      },
      {
        title: 'Keep files, links, and notes in one feed',
        detail: 'Instead of a list of one-off transfers, Lyga gives you a searchable timeline sorted by photos, links, notes, and files.',
        screenshot: {
          src: '/screenshots/dual-device-demo.png',
          alt: 'Lyga feed organizing notes, links, photos, and 4K videos',
        },
      },
      {
        title: 'Save to a folder or share a private link',
        detail: 'On Pro, incoming files from your phone can save straight into a PC folder. You can also create passcode-locked links for other people.',
        screenshot: {
          src: '/videos/folder-sync-poster.jpg',
          alt: 'Lyga Desktop Folder Auto-Save writing incoming files to a local folder',
        },
      },
    ],
    keyPointsHeading: 'When Lyga fits better than Send Anywhere',
    keyPoints: [
      'You send files, links, and notes between your own devices often and do not want to type a 6-digit key each time.',
      'You want your files locked in your browser before upload so the server never sees your key.',
      'You prefer opening a browser tab on Windows, Mac, or Linux instead of installing desktop software.',
    ],
    comparison: {
      alternativeLabel: 'Send Anywhere',
      rows: [
        { feature: 'Connecting devices', alternative: 'New 6-digit key per transfer', lyga: 'Pair once with a QR code' },
        { feature: 'History & notes', alternative: 'One-off transfer list', lyga: 'Searchable feed for files, links & notes' },
        { feature: 'Encryption keys', alternative: 'Managed during transfer', lyga: 'Locked in your browser' },
        { feature: 'Desktop install', alternative: 'App for full desktop features', lyga: 'None (runs in any browser)' },
      ],
    },
    faqs: [
      {
        question: 'Can I still send a file to someone else like Send Anywhere?',
        answer:
          'Yes. Create a private Share Link for any file (or up to 50 files on Pro), with an optional passcode or a limit of one download.',
      },
      {
        question: 'Do both devices have to be open at the same time?',
        answer:
          'No. Files wait safely in your feed, so you can send from your phone while your computer is asleep.',
      },
    ],
    relatedSlugs: [
      'lyga-vs-wetransfer',
      'encrypted-file-transfer-no-install',
      'airdrop-alternative-iphone-windows',
    ],
  },
  {
    slug: 'lyga-vs-google-drive',
    kind: 'compare',
    category: 'vs. Google Drive',
    shortTitle: 'Lyga vs. Google Drive',
    title: 'Lyga vs. Google Drive: Quick phone-to-PC drops vs. cloud folders',
    metaTitle: 'Lyga vs Google Drive — Fast Encrypted File Transfer',
    metaDescription:
      'Compare Lyga and Google Drive for moving files from phone to PC. Skip folder clutter with instant QR pairing and browser-side encryption.',
    quickAnswer:
      'Google Drive is great for storing folders and collaborating on Docs, but it feels slow when you just want to move a video or link from your phone to your PC. Lyga gives you a simple encrypted feed: scan a QR code and drop your file in seconds.',
    readTime: '2 min read',
    updatedAt: SEO_LAST_MODIFIED,
    heroScreenshot: {
      src: '/screenshots/workspace-feed.png',
      alt: 'Lyga clean cross-device feed compared to cluttered cloud drive folders',
      caption: 'Drop files in a simple feed instead of digging through cloud folders.',
    },
    steps: [
      {
        title: 'Skip picking folders on your phone',
        detail: 'Open Lyga and drop a 4K video or photo right into your feed. There are no folders to choose or sync queues to wait on.',
        screenshot: {
          src: '/screenshots/dual-device-demo.png',
          alt: 'Lyga mobile and desktop feed showing instant 4K video transfer',
        },
      },
      {
        title: 'Keep your files private by default',
        detail: 'Your browser locks every item before uploading it, whereas Google Drive holds the encryption keys on its own servers.',
        screenshot: {
          src: '/screenshots/workspace-feed.png',
          alt: 'Lyga workspace showing client-side encrypted feed',
        },
      },
      {
        title: 'Auto-save to your PC or convert HEIC photos',
        detail: 'Pro saves incoming files straight into a local folder on Windows or Mac and converts iPhone HEIC photos to JPG in one click.',
        screenshot: {
          src: '/videos/heic-to-jpg-poster.jpg',
          alt: 'Lyga 1-click HEIC to JPG conversion in the browser',
        },
      },
    ],
    keyPointsHeading: 'Why people use Lyga alongside Google Drive',
    keyPoints: [
      'You do not have to sign into your personal Google account on a work or shared computer. Use Shared Device mode to wipe keys on sign-out.',
      'Built for quick links, code snippets, and 4K clips that would otherwise clutter your Drive folders.',
      'Everything is encrypted in your browser before it leaves your device.',
    ],
    comparison: {
      alternativeLabel: 'Google Drive',
      rows: [
        { feature: 'Quick phone-to-PC drop', alternative: 'Pick folder, upload, find on PC', lyga: 'Scan QR and drop in one feed' },
        { feature: 'Private encryption keys', alternative: 'Provider holds keys', lyga: 'Locked in your browser' },
        { feature: 'Quick links & code', alternative: 'Create a Doc or file', lyga: 'Built-in feed items, 1-click copy' },
        { feature: 'Shared / work PC safety', alternative: 'Full Google account sign-in', lyga: 'Shared Device mode wipes keys' },
      ],
    },
    faqs: [
      {
        question: 'Does Lyga replace Google Drive for team folders?',
        answer:
          'Google Drive is still better for shared team folders and Docs. Lyga is built for fast, private transfers and notes between your own devices.',
      },
      {
        question: 'Can I keep files permanently on Lyga?',
        answer:
          `Free keeps uploaded files for ${PLANS.free.expiryLabel} (your notes and links stay). Pro gives you ${PLANS.pro.maxStorageLabel} of storage that never expires.`,
      },
    ],
    relatedSlugs: [
      'send-files-phone-to-pc',
      'safe-transfers-on-shared-computers',
      'lyga-vs-wetransfer',
    ],
  },
];

export const ALL_SEO_CONTENT: readonly SeoGuide[] = [...SEO_GUIDES, ...SEO_COMPARISONS];

export function getGuideBySlug(slug: string): SeoGuide | undefined {
  return SEO_GUIDES.find((guide) => guide.slug === slug);
}

export function getComparisonBySlug(slug: string): SeoGuide | undefined {
  return SEO_COMPARISONS.find((item) => item.slug === slug);
}

export function getSeoContentBySlug(slug: string): SeoGuide | undefined {
  return ALL_SEO_CONTENT.find((item) => item.slug === slug);
}

export function getSeoContentHref(item: Pick<SeoGuide, 'kind' | 'slug'>): string {
  return item.kind === 'compare' ? `/compare/${item.slug}` : `/guides/${item.slug}`;
}

export function resolveSiteOriginForRequest(rawHost?: string | null, rawProto?: string | null): string {
  const host = normalizeHost(rawHost);
  const hostname = stripPort(host);
  if (!hostname || hostname === 'uselyga.com' || hostname === 'www.uselyga.com') {
    return MARKETING_SITE_URL;
  }
  const proto = rawProto?.replace(/:$/, '') || (hostname === 'localhost' || hostname === '127.0.0.1' ? 'http' : 'https');
  return `${proto}://${host}`;
}

export function buildHomepageJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${MARKETING_SITE_URL}/#organization`,
        name: SITE_NAME,
        url: MARKETING_SITE_URL,
        logo: {
          '@type': 'ImageObject',
          url: `${MARKETING_SITE_URL}/icon-512.png`,
          width: 512,
          height: 512,
        },
        contactPoint: {
          '@type': 'ContactPoint',
          email: 'support@uselyga.com',
          contactType: 'customer support',
        },
      },
      {
        '@type': 'WebSite',
        '@id': `${MARKETING_SITE_URL}/#website`,
        name: SITE_NAME,
        url: MARKETING_SITE_URL,
        description: SITE_DESCRIPTION,
        publisher: {
          '@id': `${MARKETING_SITE_URL}/#organization`,
        },
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${MARKETING_SITE_URL}/#software`,
        name: SITE_NAME,
        applicationCategory: 'UtilitiesApplication',
        operatingSystem: 'Web, iOS, Android, Windows, macOS, Linux',
        url: MARKETING_SITE_URL,
        description: SITE_DESCRIPTION,
        screenshot: `${MARKETING_SITE_URL}/screenshots/dual-device-demo.png`,
        featureList: [
          'Full-resolution 4K video and RAW photo transfers between phone and computer',
          'Client-side AES-256-GCM end-to-end encryption in the browser',
          'Instant QR code pairing with zero desktop install',
          'Desktop Folder Auto-Save and 1-click HEIC to JPG conversion',
          'Encrypted Share Links with passcode lock and burn-after-download',
        ],
        offers: [
          {
            '@type': 'Offer',
            name: PLANS.free.name,
            price: String(PLANS.free.priceGbp),
            priceCurrency: 'GBP',
            description: `Up to ${PLANS.free.maxFileLabel} per file, ${PLANS.free.maxStorageLabel} active storage, ${PLANS.free.expiryLabel} file retention, ${PLANS.free.maxDevices} paired devices.`,
          },
          ...SUPPORTED_CURRENCIES.map((code) => {
            const p = CURRENCY_PRICING[code];
            return {
              '@type': 'Offer',
              name: `${PLANS.pro.name} (${p.shortLabel})`,
              price: String(p.proMonthlyNum),
              priceCurrency: p.isoCurrency,
              description: `Up to ${PLANS.pro.maxFileLabel} per file, ${PLANS.pro.maxStorageLabel} permanent storage, ${PLANS.pro.maxDevices} paired devices, Desktop Folder Auto-Save, HEIC to JPG, and 50-item Share Links.`,
            };
          }),
        ],
      },
      {
        '@type': 'FAQPage',
        '@id': `${MARKETING_SITE_URL}/#faq`,
        mainEntity: SITE_FAQS.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: faq.answer,
          },
        })),
      },
    ],
  };
}

export function buildBreadcrumbJsonLd(items: { name: string; path: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: `${MARKETING_SITE_URL}${item.path}`,
    })),
  };
}

export function buildArticleJsonLd(guide: SeoGuide) {
  const path = getSeoContentHref(guide);
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: guide.title,
    description: guide.metaDescription,
    datePublished: guide.updatedAt,
    dateModified: guide.updatedAt,
    mainEntityOfPage: `${MARKETING_SITE_URL}${path}`,
    image: `${MARKETING_SITE_URL}/og-image.png`,
    author: {
      '@type': 'Organization',
      name: SITE_NAME,
      url: MARKETING_SITE_URL,
    },
    publisher: {
      '@type': 'Organization',
      name: SITE_NAME,
      url: MARKETING_SITE_URL,
      logo: {
        '@type': 'ImageObject',
        url: `${MARKETING_SITE_URL}/icon-512.png`,
      },
    },
  };
}
