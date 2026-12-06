'use client';

import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  AlignLeft,
  Archive,
  ArrowDownToLine,
  ArrowLeft,
  Check,
  ChevronDown,
  Code2,
  Copy,
  Download,
  Eye,
  FileArchive,
  FileText,
  FileVideo,
  FolderDown,
  Image as ImageIcon,
  LayoutGrid,
  Link2,
  List,
  ListFilter,
  Lock,
  Monitor,
  MoreHorizontal,
  Pin,
  Plus,
  QrCode,
  Search,
  Share2,
  ShieldCheck,
  Smartphone,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import styles from './WorkspaceDemo.module.css';

type FilterTab = 'all' | 'text' | 'media' | 'link' | 'file';
export type BadgeTone = 'video' | 'image' | 'pdf' | 'zip';
type MediaView = 'grid' | 'list';
type SortBy = 'newest' | 'oldest' | 'largest';

interface DemoItem {
  id: string;
  filterKind: Exclude<FilterTab, 'all'>;
  kind: 'media' | 'file' | 'code' | 'link' | 'text';
  ext?: string;
  tone?: BadgeTone;
  isSelf: boolean;
  sender: string;
  dotColor: string;
  time: string;
  title: string;
  hostname?: string;
  content?: string;
  sizeLabel?: string;
  bytesMb: number;
  pinned: boolean;
  shared: boolean;
  saved?: boolean;
}

interface DemoSharedLink {
  id: string;
  itemId: string;
  title: string;
  expiry: string;
  downloads: number;
}

const HERO_FEED_ITEM_IDS = new Set(['item-video', 'item-note']);

const INITIAL_ITEMS: readonly DemoItem[] = [
  {
    id: 'item-video',
    filterKind: 'media',
    kind: 'media',
    ext: 'MOV',
    tone: 'video',
    isSelf: false,
    sender: 'My Phone',
    dotColor: '#7dd3fc',
    time: 'Just now',
    title: 'IMG_4092.MOV',
    sizeLabel: '1.4 GB',
    bytesMb: 1400,
    pinned: false,
    shared: false,
    saved: false,
  },
  {
    id: 'item-note',
    filterKind: 'text',
    kind: 'text',
    isSelf: true,
    sender: 'This browser',
    dotColor: '#2dd4bf',
    time: 'Just now',
    title: 'Studio-5G · guest-4821',
    content: 'Studio-5G · guest-4821',
    bytesMb: 0.001,
    pinned: false,
    shared: false,
  },
  {
    id: 'item-heic',
    filterKind: 'media',
    kind: 'media',
    ext: 'HEIC',
    tone: 'image',
    isSelf: false,
    sender: 'My Phone',
    dotColor: '#7dd3fc',
    time: '2m ago',
    title: 'Studio_Shot.HEIC',
    sizeLabel: '12.8 MB',
    bytesMb: 12.8,
    pinned: false,
    shared: false,
    saved: false,
  },
  {
    id: 'item-code',
    filterKind: 'text',
    kind: 'code',
    isSelf: true,
    sender: 'This browser',
    dotColor: '#2dd4bf',
    time: '5m ago',
    title: 'deploy.ts',
    content:
      "const url = `${origin}/d#key=${keyBase64}`;\nawait navigator.clipboard.writeText(url);",
    bytesMb: 0.002,
    pinned: true,
    shared: false,
  },
  {
    id: 'item-link',
    filterKind: 'link',
    kind: 'link',
    isSelf: false,
    sender: 'My Phone',
    dotColor: '#7dd3fc',
    time: '8m ago',
    title: 'https://figma.com/file/lyga-q3-deck',
    hostname: 'figma.com',
    content: 'https://figma.com/file/lyga-q3-deck',
    bytesMb: 0.002,
    pinned: false,
    shared: false,
  },
  {
    id: 'item-pdf',
    filterKind: 'file',
    kind: 'file',
    ext: 'PDF',
    tone: 'pdf',
    isSelf: true,
    sender: 'This browser',
    dotColor: '#2dd4bf',
    time: '12m ago',
    title: 'Q3_Pitch_Deck.pdf',
    sizeLabel: '18.4 MB',
    bytesMb: 18.4,
    pinned: false,
    shared: true,
    saved: false,
  },
];

const INITIAL_SHARED_LINKS: readonly DemoSharedLink[] = [
  {
    id: 'dl-1',
    itemId: 'item-pdf',
    title: 'Q3_Pitch_Deck.pdf',
    expiry: '23h left',
    downloads: 0,
  },
];

const PHONE_DROPS: ReadonlyArray<Omit<DemoItem, 'id' | 'time' | 'pinned' | 'shared'>> = [
  {
    filterKind: 'media',
    kind: 'media',
    ext: 'HEIC',
    tone: 'image',
    isSelf: false,
    sender: 'My Phone',
    dotColor: '#7dd3fc',
    title: 'Desk_Setup.HEIC',
    sizeLabel: '9.4 MB',
    bytesMb: 9.4,
    saved: false,
  },
  {
    filterKind: 'media',
    kind: 'media',
    ext: 'MOV',
    tone: 'video',
    isSelf: false,
    sender: 'My Phone',
    dotColor: '#7dd3fc',
    title: 'Sunset_Clip.MOV',
    sizeLabel: '420 MB',
    bytesMb: 420,
    saved: false,
  },
  {
    filterKind: 'text',
    kind: 'text',
    isSelf: false,
    sender: 'My Phone',
    dotColor: '#7dd3fc',
    title: 'Studio-5G · guest-4821',
    content: 'Studio-5G · guest-4821',
    bytesMb: 0.001,
  },
];

export function DemoFileBadge({
  ext = 'FILE',
  tone = 'pdf',
  large = false,
}: {
  ext?: string;
  tone?: BadgeTone;
  large?: boolean;
}) {
  const Icon =
    tone === 'video'
      ? FileVideo
      : tone === 'image'
        ? ImageIcon
        : tone === 'zip'
          ? FileArchive
          : FileText;

  return (
    <div
      className={`${styles.darkFileBadge} ${large ? styles.darkFileBadgeLg : ''}`}
      data-tone={tone}
    >
      <span className={styles.darkFileIconTop}>
        <Icon size={large ? 16 : 14} strokeWidth={2} aria-hidden="true" />
      </span>
      <span className={styles.darkFileExt}>{ext}</span>
    </div>
  );
}

export function WorkspaceDemo() {
  const [items, setItems] = useState<DemoItem[]>(() => [...INITIAL_ITEMS]);
  const [sharedLinks, setSharedLinks] = useState<DemoSharedLink[]>(() => [...INITIAL_SHARED_LINKS]);
  const [activeFilter, setActiveFilter] = useState<FilterTab>('all');
  const [mediaView, setMediaView] = useState<MediaView>('grid');
  const [sortBy, setSortBy] = useState<SortBy>('newest');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [catSearchQuery, setCatSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [qrOpen, setQrOpen] = useState(false);
  const [storageOpen, setStorageOpen] = useState(false);
  const [autoSave, setAutoSave] = useState(true);
  const [folderSavingFile, setFolderSavingFile] = useState<string | null>(null);
  const [uploadStatus, setUploadStatus] = useState<{ label: string; pct: number } | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [phoneSending, setPhoneSending] = useState(false);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [userItemIds, setUserItemIds] = useState<string[]>([]);

  const rootRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const phoneDropIdxRef = useRef(0);
  const timersRef = useRef<Set<number>>(new Set());

  const scheduleTimeout = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current.delete(id);
      fn();
    }, ms);
    timersRef.current.add(id);
    return id;
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
    };
  }, []);

  const showToast = useCallback(
    (msg: string) => {
      setToastMsg(msg);
      scheduleTimeout(() => {
        setToastMsg((curr) => (curr === msg ? null : curr));
      }, 2400);
    },
    [scheduleTimeout]
  );

  const pulseSyncing = useCallback(() => {
    setIsSyncing(true);
    scheduleTimeout(() => setIsSyncing(false), 750);
  }, [scheduleTimeout]);

  const showFolderProgress = useCallback(
    (fileName: string) => {
      setFolderSavingFile(fileName);
      scheduleTimeout(() => {
        setFolderSavingFile((curr) => (curr === fileName ? null : curr));
      }, 2200);
    },
    [scheduleTimeout]
  );

  // Close menus on outside click
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (!target.closest(`[data-menu-wrap="true"]`)) {
        setOpenMenuId(null);
      }
      if (!target.closest(`[data-attach-wrap="true"]`)) {
        setAttachOpen(false);
      }
      if (!target.closest(`[data-filter-wrap="true"]`)) {
        setFilterMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const counts = useMemo(() => {
    let text = 0;
    let media = 0;
    let link = 0;
    let file = 0;
    let mediaMb = 0;
    let fileMb = 0;
    for (const it of items) {
      if (it.filterKind === 'text') text++;
      else if (it.filterKind === 'media') {
        media++;
        mediaMb += it.bytesMb;
      } else if (it.filterKind === 'link') link++;
      else if (it.filterKind === 'file') {
        file++;
        fileMb += it.bytesMb;
      }
    }
    return { text, media, link, file, mediaMb, fileMb, totalGb: (mediaMb + fileMb) / 1000 };
  }, [items]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const userItemSet = useMemo(() => new Set(userItemIds), [userItemIds]);

  const feedVisibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      return items.filter((it) =>
        [it.title, it.content, it.sender, it.sizeLabel]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q)
      );
    }
    return items.filter((it) => userItemSet.has(it.id) || HERO_FEED_ITEM_IDS.has(it.id));
  }, [items, searchQuery, userItemSet]);

  const categoryVisibleItems = useMemo(() => {
    if (activeFilter === 'all') return [];
    const q = catSearchQuery.trim().toLowerCase();
    let list = items.filter((it) => it.filterKind === activeFilter);
    if (q) {
      list = list.filter((it) =>
        [it.title, it.content, it.sender].filter(Boolean).join(' ').toLowerCase().includes(q)
      );
    }
    if (sortBy === 'oldest') list = [...list].reverse();
    else if (sortBy === 'largest' && (activeFilter === 'media' || activeFilter === 'file')) {
      list = [...list].sort((a, b) => b.bytesMb - a.bytesMb);
    }
    return list;
  }, [activeFilter, catSearchQuery, items, sortBy]);

  const animateEncryptAndAdd = (label: string, nextItem: DemoItem) => {
    pulseSyncing();
    setUploadStatus({ label, pct: 40 });
    scheduleTimeout(() => setUploadStatus({ label, pct: 100 }), 160);
    scheduleTimeout(() => {
      setUploadStatus(null);
      const isFileItem = nextItem.kind === 'media' || nextItem.kind === 'file';
      const itemToAdd =
        isFileItem && autoSave ? { ...nextItem, saved: true } : nextItem;
      setItems((prev) => [itemToAdd, ...prev]);
      setUserItemIds((prev) => [...prev, itemToAdd.id]);
      if (isFileItem && autoSave) {
        showFolderProgress(nextItem.title);
      }
      if (streamRef.current) streamRef.current.scrollTop = 0;
    }, 400);
  };

  const handleSendFromPhone = () => {
    if (phoneSending) return;
    const spec = PHONE_DROPS[phoneDropIdxRef.current % PHONE_DROPS.length];
    phoneDropIdxRef.current += 1;
    setPhoneSending(true);
    pulseSyncing();

    scheduleTimeout(() => {
      setPhoneSending(false);
      const isFileItem = spec.kind === 'media' || spec.kind === 'file';
      const created: DemoItem = {
        ...spec,
        id: `item-phone-${Date.now()}`,
        time: 'Just now',
        pinned: false,
        shared: false,
        saved: isFileItem && autoSave,
      };
      setItems((prev) => [created, ...prev]);
      setUserItemIds((prev) => [...prev, created.id]);
      if (isFileItem && autoSave) {
        showFolderProgress(created.title);
      }
      showToast(`Received ${created.title} from My Phone`);
      if (streamRef.current) streamRef.current.scrollTop = 0;
    }, 450);
  };

  const handleComposerSubmit = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    const isUrl = activeFilter === 'link' || /^https?:\/\//i.test(text);
    animateEncryptAndAdd(isUrl ? 'Link (1 KB)' : 'Note (1 KB)', {
      id: `item-${Date.now()}`,
      filterKind: isUrl ? 'link' : 'text',
      kind: isUrl ? 'link' : 'text',
      isSelf: true,
      sender: 'This browser',
      dotColor: '#2dd4bf',
      time: 'Just now',
      title: text,
      hostname: isUrl ? text.replace(/^https?:\/\//i, '').split('/')[0] : undefined,
      content: text,
      bytesMb: 0.002,
      pinned: false,
      shared: false,
    });
  };

  const handleItemAction = (
    act:
      | 'preview'
      | 'save-folder'
      | 'download-copy'
      | 'heic-jpg'
      | 'copy'
      | 'pin'
      | 'share'
      | 'delete',
    item: DemoItem
  ) => {
    setOpenMenuId(null);

    if (act === 'preview') {
      showToast(`Opening full-quality preview for ${item.title}`);
    } else if (act === 'save-folder') {
      setItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, saved: true } : it)));
      showFolderProgress(item.title);
      showToast(`Saved ${item.title} to Lyga folder`);
    } else if (act === 'download-copy') {
      showToast(`Downloaded ${item.title}`);
    } else if (act === 'heic-jpg') {
      const jpgName = item.title.replace(/\.heic$/i, '.jpg');
      showToast(`Saved ${jpgName} locally`);
    } else if (act === 'copy') {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(item.content ?? item.title).catch(() => undefined);
      }
      showToast('Copied to clipboard');
    } else if (act === 'pin') {
      setItems((prev) =>
        prev.map((it) => (it.id === item.id ? { ...it, pinned: !it.pinned } : it))
      );
      showToast(item.pinned ? 'Unpinned' : 'Pinned');
    } else if (act === 'share') {
      setItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, shared: true } : it)));
      setSharedLinks((prev) =>
        prev.some((d) => d.itemId === item.id)
          ? prev
          : [
              {
                id: `dl-${Date.now()}`,
                itemId: item.id,
                title: item.title,
                expiry: '24h left',
                downloads: 0,
              },
              ...prev,
            ]
      );
      showToast('Created encrypted shared link');
    } else if (act === 'delete') {
      setItems((prev) => prev.filter((it) => it.id !== item.id));
      setSharedLinks((prev) => prev.filter((d) => d.itemId !== item.id));
      setSelectedIds((prev) => prev.filter((sid) => sid !== item.id));
      showToast('Deleted across devices');
    }
  };

  const renderItemMenu = (item: DemoItem, alignLeft = false) => {
    if (openMenuId !== item.id) return null;
    const isFile = item.kind === 'media' || item.kind === 'file';
    const isHeic = isFile && item.ext?.toUpperCase() === 'HEIC';

    return (
      <div className={`${styles.bubbleMenuDropdown} ${alignLeft ? styles.bubbleMenuDropdownLeft : ''}`}>
        {isFile && (
          <>
            <button
              type="button"
              className={styles.bubbleMenuItem}
              onClick={() => handleItemAction('preview', item)}
            >
              <Eye size={13} aria-hidden="true" />
              <span>Preview</span>
            </button>
            <button
              type="button"
              className={styles.bubbleMenuItem}
              onClick={() => handleItemAction('save-folder', item)}
            >
              <FolderDown size={13} aria-hidden="true" />
              <span>Save to Lyga</span>
            </button>
            <button
              type="button"
              className={styles.bubbleMenuItem}
              onClick={() => handleItemAction('download-copy', item)}
            >
              <ArrowDownToLine size={13} aria-hidden="true" />
              <span>Download copy</span>
            </button>
          </>
        )}
        {isHeic && (
          <button
            type="button"
            className={styles.bubbleMenuItem}
            onClick={() => handleItemAction('heic-jpg', item)}
          >
            <ArrowDownToLine size={13} aria-hidden="true" />
            <span>Save as JPG</span>
          </button>
        )}
        <button
          type="button"
          className={styles.bubbleMenuItem}
          onClick={() => handleItemAction('share', item)}
        >
          <Share2 size={13} aria-hidden="true" />
          <span>Share</span>
        </button>
        <button
          type="button"
          className={styles.bubbleMenuItem}
          onClick={() => handleItemAction('pin', item)}
        >
          <Pin size={13} aria-hidden="true" />
          <span>{item.pinned ? 'Unpin' : 'Pin'}</span>
        </button>
        <div className={styles.bubbleMenuDivider} />
        <button
          type="button"
          className={styles.bubbleMenuItem}
          data-danger="true"
          onClick={() => handleItemAction('delete', item)}
        >
          <Trash2 size={13} aria-hidden="true" />
          <span>Delete</span>
        </button>
      </div>
    );
  };

  const showTextComposer = activeFilter === 'all' || activeFilter === 'text' || activeFilter === 'link';
  const isCompactComposer = activeFilter === 'text' || activeFilter === 'link';

  const catNoun = (n: number) =>
    activeFilter === 'text'
      ? n === 1
        ? 'note'
        : 'notes'
      : activeFilter === 'link'
        ? n === 1
          ? 'link'
          : 'links'
        : activeFilter === 'file'
          ? n === 1
            ? 'file'
            : 'files'
          : n === 1
            ? 'item'
            : 'items';

  const catPlaceholder =
    activeFilter === 'text'
      ? 'Search notes…'
      : activeFilter === 'media'
        ? 'Search media…'
        : activeFilter === 'link'
          ? 'Search links…'
          : 'Search files…';

  const allCategorySelected =
    categoryVisibleItems.length > 0 && categoryVisibleItems.every((it) => selectedSet.has(it.id));

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((sid) => sid !== id) : [...prev, id]
    );
  };

  return (
    <div ref={rootRef} className={styles.wrapper}>
      {/* Pure /app Mineral Split-Rail Workspace */}
      <div className={styles.workspaceFrame}>
        <div className={styles.chatPane}>
          {/* Header (div, never <header>) */}
          <div className={styles.chatHeader}>
            <div className={styles.chatIdentity}>
              <svg
                className={styles.chatLogo}
                viewBox="48 48 160 178"
                fill="none"
                aria-hidden="true"
              >
                <path
                  stroke="currentColor"
                  strokeWidth="25"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M64 94L92 66v116h100l-28 28"
                />
              </svg>
              <div className={styles.chatIdentityText}>
                <div className={styles.chatTitle}>
                  <button
                    type="button"
                    className={styles.chatTitleBtn}
                    title="Back to Feed"
                    onClick={() => {
                      setActiveFilter('all');
                      setSearchOpen(false);
                      setSelectedIds([]);
                    }}
                  >
                    My Lyga
                  </button>
                </div>
                <div className={styles.chatSub}>
                  <span className={styles.chatSubEncrypted} title="End-to-end encrypted">
                    <span
                      className={`${styles.chatSubDot} ${isSyncing ? styles.chatSubDotSyncing : ''}`}
                      aria-hidden="true"
                    />
                    <span>{isSyncing ? 'Syncing…' : 'Encrypted'}</span>
                  </span>
                </div>
              </div>
            </div>

            <div className={styles.headerRight}>
              {searchOpen && activeFilter === 'all' ? (
                <div className={styles.headerSearchMorph}>
                  <button
                    type="button"
                    className={styles.headerSearchBackBtn}
                    aria-label="Back to tabs"
                    title="Back to tabs"
                    onClick={() => {
                      setSearchOpen(false);
                      setSearchQuery('');
                    }}
                  >
                    <ArrowLeft size={14} aria-hidden="true" />
                  </button>
                  <input
                    ref={searchInputRef}
                    type="search"
                    aria-label="Search all encrypted items"
                    className={styles.headerSearchInput}
                    placeholder="Search Feed, Notes, Media, Links, Files…"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.currentTarget.value)}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      className={styles.headerSearchClearBtn}
                      onClick={() => {
                        setSearchQuery('');
                        searchInputRef.current?.focus();
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
              ) : (
                <div className={styles.headerNavRow}>
                  <div className={styles.filterStrip} role="tablist" aria-label="Filter messages">
                    {(
                      [
                        ['all', 'Feed', items.length],
                        ['text', 'Notes', counts.text],
                        ['media', 'Media', counts.media],
                        ['link', 'Links', counts.link],
                        ['file', 'Files', counts.file],
                      ] as const
                    ).map(([key, label, count], idx) => (
                      <Fragment key={key}>
                        {idx === 1 && <span className={styles.filterDivider} aria-hidden="true" />}
                        <button
                          type="button"
                          role="tab"
                          aria-selected={activeFilter === key}
                          className={`${styles.filterBtn} ${
                            activeFilter === key ? styles.filterBtnActive : ''
                          }`}
                          onClick={() => {
                            setActiveFilter(key);
                            setOpenMenuId(null);
                            setFilterMenuOpen(false);
                            setSelectedIds([]);
                          }}
                        >
                          <span>{label}</span>
                          {key !== 'all' && <span className={styles.filterCount}>{count}</span>}
                        </button>
                      </Fragment>
                    ))}
                  </div>

                  {activeFilter === 'all' && (
                    <button
                      type="button"
                      className={styles.headerSearchBtn}
                      aria-label="Search all items"
                      title="Search (/)"
                      onClick={() => {
                        setSearchOpen(true);
                        scheduleTimeout(() => searchInputRef.current?.focus(), 0);
                      }}
                    >
                      <Search size={14} aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Stream or Category View */}
          <div ref={streamRef} className={styles.streamArea}>
            {activeFilter === 'all' ? (
              <>
                <div className={styles.dayPillWrap}>
                  <span className={styles.dayPill}>
                    <Lock size={11} aria-hidden="true" />
                    <span>Only your paired devices can unlock this chat</span>
                  </span>
                </div>

                {feedVisibleItems.length === 0 ? (
                  <div className={styles.emptyCategory}>No matching items in Feed.</div>
                ) : (
                  feedVisibleItems.map((item) => {
                    const isFile = item.kind === 'media' || item.kind === 'file';

                    const hoverActions = (
                      <div
                        className={styles.bubbleHoverActions}
                        data-menu-wrap="true"
                        data-menu-open={openMenuId === item.id ? 'true' : 'false'}
                      >
                        <button
                          type="button"
                          className={`${styles.actionIconBtn} ${
                            item.shared ? styles.actionIconBtnActive : ''
                          }`}
                          title="Share"
                          aria-label={`Share ${item.title}`}
                          onClick={() => handleItemAction('share', item)}
                        >
                          <Share2 size={13} aria-hidden="true" />
                        </button>
                        {!isFile && (
                          <button
                            type="button"
                            className={styles.actionIconBtn}
                            title="Copy"
                            aria-label={`Copy ${item.title}`}
                            onClick={() => handleItemAction('copy', item)}
                          >
                            <Copy size={13} aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          className={styles.actionIconBtn}
                          title="Message actions"
                          aria-label={`More actions for ${item.title}`}
                          onClick={() => {
                            setOpenMenuId((curr) => (curr === item.id ? null : item.id));
                          }}
                        >
                          <MoreHorizontal size={14} aria-hidden="true" />
                        </button>
                        {renderItemMenu(item, !item.isSelf)}
                      </div>
                    );

                    return (
                      <div
                        key={item.id}
                        className={`${styles.msgRow} ${item.isSelf ? styles.msgOut : styles.msgIn}`}
                      >
                        <div className={styles.bubbleCluster}>
                          {item.isSelf && hoverActions}
                          <div className={`${styles.bubble} ${isFile ? styles.bubbleFile : ''}`}>
                            <div className={styles.bubbleMetaRow}>
                              {!item.isSelf && (
                                <>
                                  <span className={styles.senderCaption}>{item.sender}</span>
                                  <span className={styles.metaDot} aria-hidden="true">
                                    ·
                                  </span>
                                </>
                              )}
                              <span className={styles.bubbleTime}>{item.time}</span>
                              {item.shared && <span className={styles.sharedBadge}>Shared</span>}
                            </div>

                            {isFile ? (
                              <div className={styles.attachmentCard}>
                                <button
                                  type="button"
                                  className={styles.attachmentPreviewBtn}
                                  aria-label={`Preview ${item.title}`}
                                  onClick={() => handleItemAction('preview', item)}
                                >
                                  <div className={styles.fileIconWrap}>
                                    <DemoFileBadge ext={item.ext} tone={item.tone} />
                                  </div>
                                  <div className={styles.attachmentMeta}>
                                    <div className={styles.attachmentName}>{item.title}</div>
                                    <div className={styles.attachmentSub}>
                                      {item.sizeLabel} · Never expires
                                    </div>
                                  </div>
                                </button>
                                <div className={styles.bubbleIconRow}>
                                  <button
                                    type="button"
                                    className={styles.bubbleIconBtn}
                                    title="Save to Lyga"
                                    aria-label={`Save ${item.title} to Lyga`}
                                    onClick={() => handleItemAction('save-folder', item)}
                                  >
                                    {item.saved ? (
                                      <Check size={14} strokeWidth={2.4} aria-hidden="true" />
                                    ) : (
                                      <ArrowDownToLine size={14} aria-hidden="true" />
                                    )}
                                  </button>
                                </div>
                              </div>
                            ) : item.kind === 'link' ? (
                              <div className={styles.linkPreviewCard}>
                                <div>
                                  <div className={styles.linkPreviewHostRow}>
                                    <Link2 size={13} aria-hidden="true" />
                                    <span>{item.hostname}</span>
                                  </div>
                                  <span className={styles.linkPreviewUrl}>{item.title}</span>
                                </div>
                              </div>
                            ) : item.kind === 'code' ? (
                              <pre className={styles.bubbleCode}>
                                <code>{item.content}</code>
                              </pre>
                            ) : (
                              <p className={styles.bubbleText}>{item.content}</p>
                            )}
                          </div>
                          {!item.isSelf && hoverActions}
                        </div>
                      </div>
                    );
                  })
                )}
              </>
            ) : (
              <div className={styles.categoryView}>
                <div className={styles.categoryToolbar}>
                  <div className={styles.commandBarRow}>
                    <span className={styles.categorySummary}>
                      {categoryVisibleItems.length} {catNoun(categoryVisibleItems.length)}
                    </span>
                    <div className={styles.commandControls}>
                      <div className={styles.categorySearchWrap}>
                        <Search
                          size={13}
                          className={styles.categorySearchIcon}
                          aria-hidden="true"
                        />
                        <input
                          type="search"
                          aria-label={catPlaceholder}
                          placeholder={catPlaceholder}
                          className={styles.categorySearchInput}
                          value={catSearchQuery}
                          onChange={(e) => setCatSearchQuery(e.currentTarget.value)}
                        />
                        <kbd className={styles.categorySearchKbd} aria-hidden="true">
                          /
                        </kbd>
                      </div>

                      <div className={styles.commandActionBtns} data-filter-wrap="true">
                        {activeFilter === 'media' && (
                          <button
                            type="button"
                            className={styles.commandControlBtn}
                            aria-label={
                              mediaView === 'grid' ? 'Switch to list view' : 'Switch to grid view'
                            }
                            title={mediaView === 'grid' ? 'List view' : 'Grid view'}
                            onClick={() => setMediaView((v) => (v === 'grid' ? 'list' : 'grid'))}
                          >
                            {mediaView === 'grid' ? (
                              <List size={14} aria-hidden="true" />
                            ) : (
                              <LayoutGrid size={14} aria-hidden="true" />
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          className={`${styles.commandControlBtn} ${
                            sortBy !== 'newest' || selectedIds.length > 0
                              ? styles.commandControlBtnActive
                              : ''
                          }`}
                          aria-label="Filter and options"
                          onClick={() => setFilterMenuOpen((o) => !o)}
                        >
                          <ListFilter size={14} aria-hidden="true" />
                        </button>

                        {filterMenuOpen && (
                          <div className={styles.filterMenuDropdown}>
                            <div>
                              <div className={styles.filterSectionLabel}>Sort</div>
                              <div
                                className={styles.filterSegmentGroup}
                                style={{
                                  gridTemplateColumns:
                                    activeFilter === 'media' || activeFilter === 'file'
                                      ? 'repeat(3, minmax(0, 1fr))'
                                      : 'repeat(2, minmax(0, 1fr))',
                                }}
                              >
                                {(
                                  [
                                    ['newest', 'Newest'],
                                    ['oldest', 'Oldest'],
                                    ...(activeFilter === 'media' || activeFilter === 'file'
                                      ? ([['largest', 'Largest']] as const)
                                      : []),
                                  ] as const
                                ).map(([val, label]) => (
                                  <button
                                    key={val}
                                    type="button"
                                    className={`${styles.filterSegmentBtn} ${
                                      sortBy === val ? styles.filterSegmentBtnActive : ''
                                    }`}
                                    onClick={() => {
                                      setSortBy(val);
                                      setFilterMenuOpen(false);
                                    }}
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>
                            </div>
                            {categoryVisibleItems.length > 0 && (
                              <button
                                type="button"
                                className={styles.bubbleMenuItem}
                                onClick={() => {
                                  setSelectedIds(
                                    allCategorySelected
                                      ? []
                                      : categoryVisibleItems.map((it) => it.id)
                                  );
                                  setFilterMenuOpen(false);
                                }}
                              >
                                {allCategorySelected ? 'Deselect all' : 'Select all'} (
                                {categoryVisibleItems.length})
                              </button>
                            )}
                          </div>
                        )}

                        {(activeFilter === 'media' || activeFilter === 'file') && (
                          <button
                            type="button"
                            className={styles.commandUploadBtn}
                            onClick={() => {
                              if (activeFilter === 'media') {
                                animateEncryptAndAdd('Desk_Setup.HEIC (9.4 MB)', {
                                  id: `item-${Date.now()}`,
                                  filterKind: 'media',
                                  kind: 'media',
                                  ext: 'HEIC',
                                  tone: 'image',
                                  isSelf: false,
                                  sender: 'My Phone',
                                  dotColor: '#7dd3fc',
                                  time: 'Just now',
                                  title: 'Desk_Setup.HEIC',
                                  sizeLabel: '9.4 MB',
                                  bytesMb: 9.4,
                                  pinned: false,
                                  shared: false,
                                });
                              } else {
                                animateEncryptAndAdd('Brand_Assets.zip (42.6 MB)', {
                                  id: `item-${Date.now()}`,
                                  filterKind: 'file',
                                  kind: 'file',
                                  ext: 'ZIP',
                                  tone: 'zip',
                                  isSelf: true,
                                  sender: 'This browser',
                                  dotColor: '#2dd4bf',
                                  time: 'Just now',
                                  title: 'Brand_Assets.zip',
                                  sizeLabel: '42.6 MB',
                                  bytesMb: 42.6,
                                  pinned: false,
                                  shared: false,
                                });
                              }
                            }}
                          >
                            <UploadCloud size={14} aria-hidden="true" />
                            <span>Upload</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {selectedIds.length > 0 && (
                    <div className={styles.bulkBar}>
                      <div className={styles.bulkMeta}>
                        <span>{selectedIds.length} selected</span>
                        <button
                          type="button"
                          className={styles.bulkChipBtn}
                          onClick={() =>
                            setSelectedIds(
                              allCategorySelected ? [] : categoryVisibleItems.map((it) => it.id)
                            )
                          }
                        >
                          {allCategorySelected
                            ? 'Deselect all'
                            : `Select all (${categoryVisibleItems.length})`}
                        </button>
                      </div>
                      <div className={styles.bulkActions}>
                        <button
                          type="button"
                          className={styles.bulkChipBtn}
                          onClick={() => {
                            setItems((prev) =>
                              prev.map((it) =>
                                selectedSet.has(it.id) ? { ...it, pinned: true } : it
                              )
                            );
                            setSelectedIds([]);
                            showToast('Pinned selected items');
                          }}
                        >
                          Pin
                        </button>
                        {(activeFilter === 'media' || activeFilter === 'file') && (
                          <button
                            type="button"
                            className={styles.bulkChipBtn}
                            onClick={() => {
                              setItems((prev) =>
                                prev.map((it) =>
                                  selectedSet.has(it.id) ? { ...it, saved: true } : it
                                )
                              );
                              showFolderProgress(`${selectedIds.length} files`);
                              setSelectedIds([]);
                              showToast('Saved selected files to Lyga');
                            }}
                          >
                            Save {selectedIds.length} to Lyga
                          </button>
                        )}
                        <button
                          type="button"
                          className={styles.bulkChipBtn}
                          onClick={() => {
                            const firstId = selectedIds[0];
                            const firstItem = items.find((it) => it.id === firstId);
                            setItems((prev) =>
                              prev.map((it) =>
                                selectedSet.has(it.id) ? { ...it, shared: true } : it
                              )
                            );
                            setSharedLinks((prev) => [
                              {
                                id: `dl-${Date.now()}`,
                                itemId: firstId,
                                title:
                                  selectedIds.length >= 2 && activeFilter === 'media'
                                    ? `Shared album (${selectedIds.length} items)`
                                    : (firstItem?.title ?? 'Shared item'),
                                expiry: '24h left',
                                downloads: 0,
                              },
                              ...prev,
                            ]);
                            setSelectedIds([]);
                            showToast('Created encrypted shared link');
                          }}
                        >
                          {selectedIds.length >= 2 && activeFilter === 'media'
                            ? 'Share album'
                            : 'Share'}
                        </button>
                        <button
                          type="button"
                          className={`${styles.bulkChipBtn} ${styles.bulkChipBtnDanger}`}
                          onClick={() => {
                            setItems((prev) => prev.filter((it) => !selectedSet.has(it.id)));
                            setSharedLinks((prev) => prev.filter((d) => !selectedSet.has(d.itemId)));
                            setSelectedIds([]);
                            showToast('Deleted selected items');
                          }}
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          className={styles.actionIconBtn}
                          aria-label="Clear selection"
                          onClick={() => setSelectedIds([])}
                        >
                          <X size={13} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {categoryVisibleItems.length === 0 ? (
                  <div className={styles.emptyCategory}>No items match your current filter.</div>
                ) : (
                  <div className={styles.dateGroup}>
                    <div className={styles.dateGroupLabel}>Today</div>

                    {activeFilter === 'media' && mediaView === 'grid' ? (
                      <div className={styles.mediaGrid}>
                        {categoryVisibleItems.map((item) => {
                          const isSel = selectedSet.has(item.id);
                          return (
                            <div
                              key={item.id}
                              className={`${styles.mediaTile} ${
                                isSel ? styles.mediaTileSelected : ''
                              }`}
                            >
                              <button
                                type="button"
                                className={styles.tileCheckBtn}
                                aria-label={`Select ${item.title}`}
                                onClick={() => toggleSelect(item.id)}
                              >
                                <span
                                  className={`${styles.itemCheckbox} ${
                                    isSel ? styles.itemCheckboxChecked : ''
                                  }`}
                                >
                                  {isSel && <Check size={10} strokeWidth={3} aria-hidden="true" />}
                                </span>
                              </button>
                              {item.shared && (
                                <span className={styles.mediaTileSharedPill}>
                                  <Share2 size={9} aria-hidden="true" />
                                  <span>Shared</span>
                                </span>
                              )}
                              <button
                                type="button"
                                className={styles.mediaTilePreview}
                                aria-label={`Preview ${item.title}`}
                                onClick={() => handleItemAction('preview', item)}
                              >
                                <DemoFileBadge ext={item.ext} tone={item.tone} large />
                              </button>
                              <div className={styles.mediaTileBar}>
                                <span className={styles.mediaTileName}>{item.title}</span>
                                <div className={styles.mediaTileBtns} data-menu-wrap="true">
                                  <button
                                    type="button"
                                    className={`${styles.actionIconBtn} ${
                                      item.pinned ? styles.pinActiveBtn : ''
                                    }`}
                                    aria-label={item.pinned ? 'Unpin' : 'Pin'}
                                    onClick={() => handleItemAction('pin', item)}
                                  >
                                    <Pin size={13} aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    className={styles.actionIconBtn}
                                    aria-label={`Save ${item.title} to Lyga`}
                                    onClick={() => handleItemAction('save-folder', item)}
                                  >
                                    <ArrowDownToLine size={13} aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    className={styles.actionIconBtn}
                                    aria-label={`More actions for ${item.title}`}
                                    onClick={() =>
                                      setOpenMenuId((curr) => (curr === item.id ? null : item.id))
                                    }
                                  >
                                    <MoreHorizontal size={13} aria-hidden="true" />
                                  </button>
                                  {renderItemMenu(item)}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className={styles.groupCard}>
                        {categoryVisibleItems.map((item) => {
                          const isFile = item.kind === 'media' || item.kind === 'file';
                          const isSel = selectedSet.has(item.id);
                          const showSizeCol = activeFilter === 'media' || activeFilter === 'file';
                          return (
                            <div
                              key={item.id}
                              className={`${styles.groupRow} ${
                                showSizeCol ? styles.groupTableColsFile : styles.groupTableColsNote
                              } ${isSel ? styles.groupRowSelected : ''}`}
                            >
                              <button
                                type="button"
                                className={styles.rowCheckBtn}
                                aria-label={`Select ${item.title}`}
                                onClick={() => toggleSelect(item.id)}
                              >
                                <span
                                  className={`${styles.itemCheckbox} ${
                                    isSel ? styles.itemCheckboxChecked : ''
                                  }`}
                                >
                                  {isSel && <Check size={9} strokeWidth={3} aria-hidden="true" />}
                                </span>
                              </button>

                              <div className={styles.groupRowLeft}>
                                {isFile ? (
                                  <div className={styles.fileIconWrap}>
                                    <DemoFileBadge ext={item.ext} tone={item.tone} />
                                  </div>
                                ) : item.kind === 'link' ? (
                                  <div className={styles.groupRowIcon} aria-hidden="true">
                                    <Link2 size={14} />
                                  </div>
                                ) : item.kind === 'code' ? (
                                  <div className={styles.groupRowIcon} aria-hidden="true">
                                    <Code2 size={14} />
                                  </div>
                                ) : (
                                  <div className={styles.groupRowNoteGlyph} aria-hidden="true">
                                    <AlignLeft size={15} />
                                  </div>
                                )}

                                <div className={styles.groupRowBody}>
                                  <div className={styles.groupRowTitleRow}>
                                    {item.kind === 'link' ? (
                                      <span className={styles.groupRowLink}>{item.title}</span>
                                    ) : (
                                      <button
                                        type="button"
                                        className={styles.groupRowTitleBtn}
                                        onClick={() =>
                                          handleItemAction(isFile ? 'preview' : 'copy', item)
                                        }
                                      >
                                        {isFile ? item.title : (item.content ?? item.title)}
                                      </button>
                                    )}
                                    {item.shared && <span className={styles.sharedBadge}>Shared</span>}
                                  </div>
                                </div>
                              </div>

                              <div className={styles.groupRowDevice}>
                                <span
                                  className={styles.deviceDot}
                                  style={{ backgroundColor: item.dotColor }}
                                  aria-hidden="true"
                                />
                                <span className={styles.groupRowDeviceText}>{item.sender}</span>
                              </div>

                              {showSizeCol && (
                                <div className={styles.groupRowMono}>{item.sizeLabel}</div>
                              )}
                              <div className={styles.groupRowMono}>{item.time}</div>

                              <div className={styles.groupRowActions} data-menu-wrap="true">
                                {isFile ? (
                                  <button
                                    type="button"
                                    className={styles.bubbleIconBtn}
                                    aria-label={`Save ${item.title} to Lyga`}
                                    onClick={() => handleItemAction('save-folder', item)}
                                  >
                                    <ArrowDownToLine size={13} aria-hidden="true" />
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className={styles.actionIconBtn}
                                    aria-label={`Copy ${item.title}`}
                                    onClick={() => handleItemAction('copy', item)}
                                  >
                                    <Copy size={13} aria-hidden="true" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className={styles.actionIconBtn}
                                  aria-label={`More actions for ${item.title}`}
                                  onClick={() =>
                                    setOpenMenuId((curr) => (curr === item.id ? null : item.id))
                                  }
                                >
                                  <MoreHorizontal size={13} aria-hidden="true" />
                                </button>
                                {renderItemMenu(item)}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Composer Dock */}
          <div
            className={`${styles.composerDock} ${!showTextComposer ? styles.composerDockEmpty : ''}`}
            data-attach-wrap="true"
          >
            {uploadStatus && (
              <div className={styles.uploadStatusCard} role="status" aria-live="polite">
                <div className={styles.uploadStatusTop}>
                  <span className={styles.uploadStatusName}>{uploadStatus.label}</span>
                  <span className={styles.uploadStatusMeta}>Encrypting · {uploadStatus.pct}%</span>
                </div>
                <div className={styles.uploadStatusTrack}>
                  <div
                    className={styles.uploadStatusFill}
                    style={{ width: `${uploadStatus.pct}%` }}
                  />
                </div>
              </div>
            )}

            {attachOpen && (
              <div className={styles.attachPopover} role="menu" aria-label="Attach to My Lyga">
                <button
                  type="button"
                  role="menuitem"
                  className={styles.attachPopoverItem}
                  onClick={() => {
                    setAttachOpen(false);
                    animateEncryptAndAdd('Desk_Setup.HEIC (9.4 MB)', {
                      id: `item-${Date.now()}`,
                      filterKind: 'media',
                      kind: 'media',
                      ext: 'HEIC',
                      tone: 'image',
                      isSelf: false,
                      sender: 'My Phone',
                      dotColor: '#7dd3fc',
                      time: 'Just now',
                      title: 'Desk_Setup.HEIC',
                      sizeLabel: '9.4 MB',
                      bytesMb: 9.4,
                      pinned: false,
                      shared: false,
                    });
                  }}
                >
                  <span
                    className={`${styles.attachPopoverIcon} ${styles.attachIconPhotos}`}
                    aria-hidden="true"
                  >
                    <ImageIcon size={14} />
                  </span>
                  <span>Photos &amp; Videos</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={styles.attachPopoverItem}
                  onClick={() => {
                    setAttachOpen(false);
                    animateEncryptAndAdd('Brand_Assets.zip (42.6 MB)', {
                      id: `item-${Date.now()}`,
                      filterKind: 'file',
                      kind: 'file',
                      ext: 'ZIP',
                      tone: 'zip',
                      isSelf: true,
                      sender: 'This browser',
                      dotColor: '#2dd4bf',
                      time: 'Just now',
                      title: 'Brand_Assets.zip',
                      sizeLabel: '42.6 MB',
                      bytesMb: 42.6,
                      pinned: false,
                      shared: false,
                    });
                  }}
                >
                  <span
                    className={`${styles.attachPopoverIcon} ${styles.attachIconFiles}`}
                    aria-hidden="true"
                  >
                    <FileText size={14} />
                  </span>
                  <span>Browse Files</span>
                </button>
              </div>
            )}

            <form
              className={`${styles.composerBar} ${
                isCompactComposer ? styles.composerBarCentered : ''
              }`}
              onSubmit={handleComposerSubmit}
            >
              {activeFilter === 'all' && (
                <button
                  type="button"
                  className={`${styles.attachBtn} ${attachOpen ? styles.attachBtnOpen : ''}`}
                  aria-label="Open attachment menu"
                  aria-expanded={attachOpen}
                  onClick={() => setAttachOpen((o) => !o)}
                >
                  <Plus size={18} aria-hidden="true" />
                </button>
              )}

              <input
                type="text"
                className={styles.composerInput}
                aria-label="Send a note, link, or file"
                placeholder={
                  activeFilter === 'text'
                    ? 'Write a note…'
                    : activeFilter === 'link'
                      ? 'Paste a link…'
                      : 'Send a note, link, or file…'
                }
                value={draft}
                onChange={(e) => setDraft(e.currentTarget.value)}
              />

              <button
                type="submit"
                className={styles.sendBtn}
                disabled={!draft.trim()}
                aria-label="Send message"
              >
                <span>Send ↵</span>
              </button>
            </form>
          </div>
        </div>

        {/* Right Rail (296px Mineral Split-Rail + Option A Send from phone) */}
        <aside className={styles.railPane} aria-label="Workspace">
          {/* 1. Devices */}
          <section className={styles.railSection}>
            <div className={styles.mobileWsSectionHead}>
              <div className={styles.mobileWsSectionTitleStack}>
                <h3 className={styles.mobileWsSectionTitle}>Devices</h3>
                <span className={styles.mobileWsSectionMeta}>2 of 5 connected</span>
              </div>
              <div className={styles.mobileSectionHeadRight}>
                <div className={styles.mobilePairCornerBar}>
                  <button
                    type="button"
                    className={styles.mobilePairCornerBtn}
                    aria-expanded={qrOpen}
                    onClick={() => setQrOpen((o) => !o)}
                  >
                    <QrCode size={13} aria-hidden="true" />
                    <span>{qrOpen ? 'Hide' : 'Add'}</span>
                  </button>
                  <span className={styles.mobilePairCornerDivider} aria-hidden="true" />
                  <button
                    type="button"
                    className={styles.mobilePairCornerCopyBtn}
                    aria-label="Copy pairing link"
                    title="Copy pairing link"
                    onClick={() => showToast('Pairing link copied')}
                  >
                    <Copy size={13} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            <div className={styles.mobileDevList}>
              <div className={styles.mobileDevRow}>
                <div className={styles.mobileDevLeft}>
                  <span
                    className={`${styles.mobileDevHardwareChip} ${styles.chipMint}`}
                    aria-hidden="true"
                  >
                    <Monitor size={15} />
                  </span>
                  <div className={styles.mobileDevInfo}>
                    <span className={styles.mobileDevName}>This browser</span>
                    <div className={styles.mobileDevSub}>
                      <span className={`${styles.mobileDevStatusDot} ${styles.dotMint}`} />
                      <span>Active now</span>
                      <span className={styles.mobileThisDeviceTag}>This device</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className={styles.mobileDevRow}>
                <div className={styles.mobileDevLeft}>
                  <span
                    className={`${styles.mobileDevHardwareChip} ${styles.chipSky}`}
                    aria-hidden="true"
                  >
                    <Smartphone size={15} />
                  </span>
                  <div className={styles.mobileDevInfo}>
                    <span className={styles.mobileDevName}>My Phone</span>
                    <div className={styles.mobileDevSub}>
                      <span className={`${styles.mobileDevStatusDot} ${styles.dotSky}`} />
                      <span>{phoneSending ? 'Sending…' : 'Connected'}</span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className={styles.sendFromPhoneBtn}
                  disabled={phoneSending}
                  onClick={handleSendFromPhone}
                >
                  {phoneSending ? 'Sending…' : 'Send from phone'}
                </button>
              </div>
            </div>

            {qrOpen && (
              <div className={styles.qrCollapse}>
                <div className={styles.qrCollapseTitle}>Scan to connect another device</div>
                <div>
                  Opens directly in your browser — your encryption key stays in the URL fragment.
                </div>
              </div>
            )}
          </section>

          {/* 2. Storage */}
          <section className={styles.railSection}>
            <div className={styles.mobileWsSectionHead}>
              <h3 className={styles.mobileWsSectionTitle}>Storage</h3>
              <span className={styles.mobileRetentionPill}>Never expires</span>
            </div>

            <button
              type="button"
              className={styles.mobileStorageHeroRow}
              aria-expanded={storageOpen}
              onClick={() => setStorageOpen((o) => !o)}
            >
              <span>
                <span className={styles.mobileStorageHeroNum}>
                  {counts.totalGb.toFixed(2)} GB
                </span>
                <span className={styles.mobileStorageHeroOf}>of 100 GB</span>
              </span>
              <span className={styles.mobileStoragePctBtn}>
                <span>{Math.max(1, Math.round(counts.totalGb))}% used</span>
                <ChevronDown size={13} aria-hidden="true" />
              </span>
            </button>

            <div
              className={styles.mobileVaultTrack}
              role="progressbar"
              aria-label="Storage used"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.max(1, Math.round(counts.totalGb))}
            >
              <div className={styles.vaultSeg} style={{ width: '48%', backgroundColor: '#2dd4bf' }} />
              <div className={styles.vaultSeg} style={{ width: '14%', backgroundColor: '#60a5fa' }} />
              <div className={styles.vaultSeg} style={{ width: '6%', backgroundColor: '#fbbf24' }} />
              <div className={styles.vaultSeg} style={{ width: '5%', backgroundColor: '#cbd5e1' }} />
            </div>

            {storageOpen && (
              <div className={styles.mobileVaultList}>
                <div className={styles.mobileVaultRow}>
                  <span className={styles.mobileVaultRowInfo}>
                    <span className={styles.vaultDot} style={{ backgroundColor: '#2dd4bf' }} />
                    <span>Media</span>
                  </span>
                  <span>
                    {counts.media} {counts.media === 1 ? 'item' : 'items'} ·{' '}
                    {(counts.mediaMb / 1000).toFixed(2)} GB
                  </span>
                </div>
                <div className={styles.mobileVaultRow}>
                  <span className={styles.mobileVaultRowInfo}>
                    <span className={styles.vaultDot} style={{ backgroundColor: '#60a5fa' }} />
                    <span>Files</span>
                  </span>
                  <span>
                    {counts.file} {counts.file === 1 ? 'item' : 'items'} ·{' '}
                    {counts.fileMb.toFixed(1)} MB
                  </span>
                </div>
                <div className={styles.mobileVaultRow}>
                  <span className={styles.mobileVaultRowInfo}>
                    <span className={styles.vaultDot} style={{ backgroundColor: '#fbbf24' }} />
                    <span>Links</span>
                  </span>
                  <span>
                    {counts.link} {counts.link === 1 ? 'item' : 'items'} · 2 KB
                  </span>
                </div>
                <div className={styles.mobileVaultRow}>
                  <span className={styles.mobileVaultRowInfo}>
                    <span className={styles.vaultDot} style={{ backgroundColor: '#cbd5e1' }} />
                    <span>Notes</span>
                  </span>
                  <span>
                    {counts.text} {counts.text === 1 ? 'item' : 'items'} · {counts.text * 2} KB
                  </span>
                </div>
              </div>
            )}

            <div className={styles.mobileStorageFoot}>Up to 5 GB per file</div>
          </section>

          {/* 3. Auto-save to PC */}
          <section className={styles.railSection} aria-label="Auto-save to PC">
            <div className={styles.folderStrip}>
              <div className={styles.folderStripRow}>
                <span className={styles.folderStripIdentity}>
                  <span
                    className={`${styles.folderStatusDot} ${
                      autoSave ? '' : styles.folderStatusDotOff
                    }`}
                    aria-hidden="true"
                  />
                  <span className={styles.folderName} title="Lyga">
                    Lyga
                  </span>
                </span>
                <span className={styles.folderHeaderActions}>
                  <button
                    type="button"
                    className={styles.folderLinkBtn}
                    onClick={() => showToast('Choose any local PC folder in the live app')}
                  >
                    Change
                  </button>
                  <button
                    type="button"
                    className={`${styles.folderLinkBtn} ${styles.folderLinkBtnDanger}`}
                    onClick={() => {
                      setAutoSave(false);
                      showToast('Auto-save paused');
                    }}
                  >
                    Remove
                  </button>
                </span>
              </div>

              {folderSavingFile ? (
                <div>
                  <div className={styles.folderStripRow}>
                    <span className={styles.folderProgressText}>
                      Saving {folderSavingFile} · 100%
                    </span>
                  </div>
                  <div className={styles.folderProgressLine} aria-hidden="true">
                    <div className={styles.folderProgressFill} />
                  </div>
                </div>
              ) : (
                <div className={styles.folderStripRow}>
                  <span className={styles.folderToggleLabel}>Auto-save</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoSave}
                    aria-label="Auto-save"
                    className={styles.folderSwitch}
                    onClick={() => {
                      setAutoSave((prev) => {
                        const next = !prev;
                        showToast(next ? 'Auto-save to PC enabled' : 'Auto-save paused');
                        return next;
                      });
                    }}
                  />
                </div>
              )}
            </div>
          </section>

          {/* 4. Shared links */}
          <section className={styles.railSection}>
            <div className={styles.sharedLinksHeaderRow}>
              <div className={styles.sharedLinksToggle}>
                <Share2 size={13} aria-hidden="true" />
                <span>Shared links</span>
                <span className={styles.sharedLinksCount}>{sharedLinks.length}</span>
              </div>
              {sharedLinks.length > 0 && (
                <button
                  type="button"
                  className={styles.sharedLinksAllBtn}
                  onClick={() => showToast(`${sharedLinks.length} encrypted shared link active`)}
                >
                  All ({sharedLinks.length}) →
                </button>
              )}
            </div>

            {sharedLinks.length === 0 ? (
              <p className={styles.sharedLinksEmpty}>No active links yet. Use Share on any item.</p>
            ) : (
              <div className={styles.sharedLinksList}>
                {sharedLinks.slice(0, 3).map((dl) => {
                  const isCopied = copiedLinkId === dl.id;
                  return (
                    <div key={dl.id} className={styles.sharedLinkRow}>
                      <div className={styles.sharedLinkInfo}>
                        <div className={styles.sharedLinkTitle}>{dl.title}</div>
                        <div className={styles.sharedLinkMeta}>
                          <span>{dl.expiry}</span>
                          <span aria-hidden="true">·</span>
                          <span className={styles.sharedDownloadStat}>
                            <Download size={11} aria-hidden="true" />
                            <span>{dl.downloads}</span>
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`${styles.sharedLinkCopyBtn} ${
                          isCopied ? styles.sharedLinkCopyBtnCopied : ''
                        }`}
                        onClick={() => {
                          setCopiedLinkId(dl.id);
                          showToast(`Copied shared link for ${dl.title}`);
                          scheduleTimeout(() => {
                            setCopiedLinkId((curr) => (curr === dl.id ? null : curr));
                          }, 1600);
                        }}
                      >
                        <span>{isCopied ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Footer */}
          <div className={styles.railFooter}>
            <span
              className={styles.railFooterBadge}
              title="AES-256-GCM End-to-End Encrypted · Zero-knowledge"
            >
              <Lock size={11} aria-hidden="true" />
              <span>End-to-end encrypted</span>
            </span>
            <div className={styles.railFooterActions}>
              <button
                type="button"
                className={styles.railFooterBtn}
                onClick={() => showToast('Recovery link copied')}
              >
                <ShieldCheck size={12} aria-hidden="true" />
                <span>Backup key</span>
              </button>
              <button
                type="button"
                className={styles.railFooterBtn}
                onClick={() => showToast('Exporting decrypted vault ZIP')}
              >
                <Archive size={12} aria-hidden="true" />
                <span>Export ZIP</span>
              </button>
            </div>
          </div>
        </aside>
      </div>

      {toastMsg && (
        <div className={styles.toast} role="status" aria-live="polite">
          <Check size={14} color="#2dd4bf" strokeWidth={2.4} aria-hidden="true" />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
