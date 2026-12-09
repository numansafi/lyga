import React from 'react';
import { AbsoluteFill, Easing, OffthreadVideo, interpolate, staticFile } from 'remotion';

export const FONT_SANS = "'Bricolage Grotesque', system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
export const FONT_MONO = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

export const COLORS = {
  bgCanvas: '#0a0f0e',
  bgHeader: '#101716',
  bgRail: '#0d1312',
  bgIncoming: '#101716',
  bgOutgoing: '#0f2421',
  bgPopover: '#131c1a',
  borderSubtle: 'rgba(255, 255, 255, 0.08)',
  borderStrong: 'rgba(255, 255, 255, 0.14)',
  borderMint: 'rgba(45, 212, 191, 0.34)',
  borderOutgoing: 'rgba(20, 184, 166, 0.30)',
  mintSolid: '#14b8a6',
  mintBright: '#2dd4bf',
  mintSoft: '#5eead4',
  mintText: '#99f6e4',
  peerBlue: '#7dd3fc',
  textPrimary: '#f1f5f9',
  textSecondary: '#cbd5e1',
  textMuted: '#8b9b98',
  textDim: '#64748b',
};

export const LygaBackdrop: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <AbsoluteFill
      style={{
        backgroundColor: '#072b28',
        backgroundImage: [
          'radial-gradient(ellipse 78% 58% at 50% 42%, rgba(45, 212, 191, 0.22), transparent 68%)',
          'radial-gradient(ellipse 90% 70% at 50% 0%, #166a62 0%, #0b3d39 48%, #051c1a 100%)',
        ].join(', '),
        fontFamily: FONT_SANS,
        color: COLORS.textPrimary,
        overflow: 'hidden',
      }}
    >
      <style>
        {`
          @import url('https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap');
          * { box-sizing: border-box; }
        `}
      </style>
      {children}
    </AbsoluteFill>
  );
};

export interface CameraFrameProps {
  scale?: number;
  x?: number;
  y?: number;
  children: React.ReactNode;
}

export const CameraFrame: React.FC<CameraFrameProps> = ({
  scale = 1,
  x = 0,
  y = 0,
  children,
}) => {
  return (
    <AbsoluteFill
      style={{
        transform: `translate(${x}px, ${y}px) scale(${scale})`,
        transformOrigin: '50% 50%',
      }}
    >
      {children}
    </AbsoluteFill>
  );
};

export interface SharedLinkEntry {
  id: string;
  name: string;
  meta: string;
  copied?: boolean;
  entering?: number; // 0 -> 1
}

export interface FolderSyncState {
  folderName: string;
  autoSaveOn: boolean;
  statusText?: string;
  progress?: number; // 0..100
  done?: boolean;
  highlightToggle?: boolean;
}

export interface AppWindowShellProps {
  activeTab?: 'Feed' | 'Notes' | 'Media' | 'Links' | 'Files';
  phoneHighlight?: boolean;
  folderSync: FolderSyncState;
  sharedLinks: SharedLinkEntry[];
  feedChildren: React.ReactNode;
  overlayChildren?: React.ReactNode;
  style?: React.CSSProperties;
}

export const AppWindowShell: React.FC<AppWindowShellProps> = ({
  activeTab = 'Feed',
  phoneHighlight = false,
  folderSync,
  sharedLinks,
  feedChildren,
  overlayChildren,
  style,
}) => {
  const tabs: Array<{ label: string; count?: number }> = [
    { label: 'Feed' },
    { label: 'Notes', count: 1 },
    { label: 'Media', count: 2 },
    { label: 'Links', count: 1 },
    { label: 'Files', count: 2 },
  ];

  return (
    <div
      style={{
        position: 'absolute',
        left: 110,
        top: 56,
        width: 1060,
        height: 584,
        backgroundColor: COLORS.bgCanvas,
        borderRadius: 16,
        border: `1px solid ${COLORS.borderStrong}`,
        boxShadow:
          '0 32px 80px rgba(2, 12, 11, 0.72), 0 0 0 1px rgba(94, 234, 212, 0.08)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        ...style,
      }}
    >
      {/* Header */}
      <div
        style={{
          height: 62,
          backgroundColor: COLORS.bgHeader,
          borderBottom: `1px solid ${COLORS.borderSubtle}`,
          padding: '0 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexShrink: 0,
        }}
      >
        {/* Brand */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
          <svg
            width={28}
            height={28}
            viewBox="48 48 160 178"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M64 94L92 66v116h100l-28 28"
              stroke={COLORS.mintBright}
              strokeWidth={18}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span
              style={{
                fontSize: 16,
                fontWeight: 700,
                letterSpacing: '-0.02em',
                color: COLORS.textPrimary,
                lineHeight: 1.05,
              }}
            >
              My Lyga
            </span>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '2px 8px',
                borderRadius: 999,
                backgroundColor: 'rgba(45, 212, 191, 0.08)',
                border: '1px solid rgba(45, 212, 191, 0.20)',
                fontSize: 10.5,
                fontWeight: 600,
                color: COLORS.mintText,
                lineHeight: 1.2,
                width: 'fit-content',
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  backgroundColor: COLORS.mintBright,
                }}
              />
              Encrypted
            </span>
          </div>
        </div>

        {/* Tabs + Search */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          {tabs.map((tab, idx) => {
            const isActive = tab.label === activeTab;
            return (
              <React.Fragment key={tab.label}>
                {idx === 1 && (
                  <span
                    style={{
                      width: 1,
                      height: 16,
                      backgroundColor: 'rgba(255, 255, 255, 0.12)',
                    }}
                  />
                )}
                <div
                  style={{
                    position: 'relative',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    fontSize: 13,
                    fontWeight: isActive ? 700 : 500,
                    color: isActive ? COLORS.textPrimary : COLORS.textMuted,
                    padding: '6px 2px',
                  }}
                >
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' && (
                    <span
                      style={{
                        fontFamily: FONT_MONO,
                        fontSize: 11,
                        color: COLORS.textDim,
                      }}
                    >
                      {tab.count}
                    </span>
                  )}
                  {isActive && (
                    <span
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        bottom: -1,
                        height: 2,
                        borderRadius: 2,
                        backgroundColor: COLORS.mintBright,
                      }}
                    />
                  )}
                </div>
              </React.Fragment>
            );
          })}

          <div
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              border: `1px solid ${COLORS.borderSubtle}`,
              backgroundColor: 'rgba(255, 255, 255, 0.02)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: COLORS.textMuted,
            }}
          >
            <SearchIcon size={14} />
          </div>
        </div>
      </div>

      {/* Main split body */}
      <div style={{ display: 'flex', flex: 1, minHeight: 0, position: 'relative' }}>
        {/* Left Feed column */}
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            minWidth: 0,
            backgroundColor: COLORS.bgCanvas,
            position: 'relative',
          }}
        >
          {/* Feed content */}
          <div
            style={{
              flex: 1,
              padding: '16px 22px',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              overflow: 'hidden',
              position: 'relative',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 4 }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '5px 12px',
                  borderRadius: 999,
                  backgroundColor: 'rgba(255, 255, 255, 0.03)',
                  border: `1px solid ${COLORS.borderSubtle}`,
                  fontSize: 11.5,
                  color: COLORS.textMuted,
                }}
              >
                <LockIcon size={11} />
                <span>Only your paired devices can unlock this chat</span>
              </div>
            </div>

            {feedChildren}
          </div>

          {/* Composer */}
          <div
            style={{
              padding: '10px 18px 14px',
              borderTop: `1px solid ${COLORS.borderSubtle}`,
              backgroundColor: COLORS.bgCanvas,
            }}
          >
            <div
              style={{
                height: 44,
                borderRadius: 999,
                border: `1px solid ${COLORS.borderSubtle}`,
                backgroundColor: COLORS.bgHeader,
                padding: '0 6px 0 8px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: '50%',
                    border: `1px solid ${COLORS.borderSubtle}`,
                    backgroundColor: 'rgba(255, 255, 255, 0.03)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: COLORS.textSecondary,
                    fontSize: 16,
                  }}
                >
                  +
                </div>
                <span style={{ fontSize: 13, color: COLORS.textDim }}>
                  Send a note, link, or file...
                </span>
              </div>
              <div
                style={{
                  height: 32,
                  padding: '0 14px',
                  borderRadius: 999,
                  backgroundColor: 'rgba(20, 184, 166, 0.16)',
                  border: '1px solid rgba(45, 212, 191, 0.25)',
                  color: COLORS.mintSoft,
                  fontSize: 12.5,
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                Send ↵
              </div>
            </div>
          </div>
        </div>

        {/* Right Rail */}
        <div
          style={{
            width: 274,
            backgroundColor: COLORS.bgRail,
            borderLeft: `1px solid ${COLORS.borderSubtle}`,
            padding: 12,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            flexShrink: 0,
          }}
        >
          {/* Devices Card */}
          <div
            style={{
              backgroundColor: COLORS.bgHeader,
              border: `1px solid ${COLORS.borderSubtle}`,
              borderRadius: 12,
              padding: '10px 11px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: COLORS.textPrimary }}>
                  Devices
                </div>
                <div style={{ fontSize: 10.5, color: COLORS.textDim }}>2 of 5 connected</div>
              </div>
              <div
                style={{
                  padding: '3px 8px',
                  borderRadius: 7,
                  border: `1px solid ${COLORS.borderSubtle}`,
                  fontSize: 11,
                  fontWeight: 600,
                  color: COLORS.textSecondary,
                }}
              >
                Add
              </div>
            </div>

            <div
              style={{
                padding: '7px 9px',
                borderRadius: 9,
                backgroundColor: 'rgba(20, 184, 166, 0.06)',
                border: '1px solid rgba(45, 212, 191, 0.22)',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <LaptopIcon size={14} color={COLORS.mintBright} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: COLORS.textPrimary }}>
                  This browser
                </div>
                <div style={{ fontSize: 10, color: COLORS.mintSoft }}>Active now · This device</div>
              </div>
            </div>

            <div
              style={{
                padding: '7px 9px',
                borderRadius: 9,
                backgroundColor: phoneHighlight
                  ? 'rgba(125, 211, 252, 0.11)'
                  : 'rgba(255, 255, 255, 0.02)',
                border: phoneHighlight
                  ? '1px solid rgba(125, 211, 252, 0.45)'
                  : `1px solid ${COLORS.borderSubtle}`,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <PhoneIcon size={14} color={COLORS.peerBlue} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: COLORS.textPrimary }}>
                  My Phone
                </div>
                <div style={{ fontSize: 10, color: COLORS.peerBlue }}>• Connected</div>
              </div>
            </div>
          </div>

          {/* Storage Card */}
          <div
            style={{
              backgroundColor: COLORS.bgHeader,
              border: `1px solid ${COLORS.borderSubtle}`,
              borderRadius: 12,
              padding: '10px 11px',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 12.5, fontWeight: 700 }}>Storage</span>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 600,
                  padding: '2px 7px',
                  borderRadius: 999,
                  backgroundColor: 'rgba(45, 212, 191, 0.08)',
                  border: '1px solid rgba(45, 212, 191, 0.2)',
                  color: COLORS.mintText,
                }}
              >
                Never expires
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, fontFamily: FONT_MONO }}>
                1.43 GB{' '}
                <span style={{ fontSize: 10.5, fontWeight: 400, color: COLORS.textMuted }}>
                  of 100 GB
                </span>
              </span>
              <span style={{ fontSize: 10.5, color: COLORS.textDim }}>1% used</span>
            </div>
            <div
              style={{
                height: 5,
                borderRadius: 999,
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                overflow: 'hidden',
                display: 'flex',
                gap: 2,
              }}
            >
              <div style={{ width: '32%', backgroundColor: '#2dd4bf', borderRadius: 999 }} />
              <div style={{ width: '16%', backgroundColor: '#60a5fa', borderRadius: 999 }} />
              <div style={{ width: '8%', backgroundColor: '#fbbf24', borderRadius: 999 }} />
            </div>
          </div>

          {/* Auto-save to PC Card */}
          <div
            style={{
              backgroundColor: COLORS.bgHeader,
              border: folderSync.highlightToggle
                ? `1px solid ${COLORS.borderMint}`
                : `1px solid ${COLORS.borderSubtle}`,
              borderRadius: 12,
              padding: '10px 11px',
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    backgroundColor: folderSync.autoSaveOn ? COLORS.mintBright : COLORS.textDim,
                  }}
                />
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>{folderSync.folderName}</span>
              </div>
              <span style={{ fontSize: 10.5, color: COLORS.textMuted }}>Change · Remove</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 11.5, color: COLORS.textSecondary }}>Auto-save to PC</span>
              <div
                style={{
                  width: 34,
                  height: 19,
                  borderRadius: 999,
                  backgroundColor: folderSync.autoSaveOn
                    ? COLORS.mintSolid
                    : 'rgba(255, 255, 255, 0.14)',
                  padding: 2,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: folderSync.autoSaveOn ? 'flex-end' : 'flex-start',
                }}
              >
                <div
                  style={{
                    width: 15,
                    height: 15,
                    borderRadius: '50%',
                    backgroundColor: '#ffffff',
                  }}
                />
              </div>
            </div>

            {folderSync.statusText && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: 10.5,
                    fontFamily: FONT_MONO,
                    color: folderSync.done ? COLORS.mintSoft : COLORS.textSecondary,
                  }}
                >
                  <span>{folderSync.statusText}</span>
                  {typeof folderSync.progress === 'number' && (
                    <span>{Math.round(folderSync.progress)}%</span>
                  )}
                </div>
                {typeof folderSync.progress === 'number' && (
                  <div
                    style={{
                      height: 4,
                      borderRadius: 999,
                      backgroundColor: 'rgba(255, 255, 255, 0.08)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        height: '100%',
                        width: `${Math.min(100, Math.max(0, folderSync.progress))}%`,
                        backgroundColor: COLORS.mintBright,
                        borderRadius: 999,
                      }}
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Shared links Card */}
          <div
            style={{
              backgroundColor: COLORS.bgHeader,
              border: `1px solid ${COLORS.borderSubtle}`,
              borderRadius: 12,
              padding: '10px 11px',
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
              flex: 1,
              minHeight: 0,
              overflow: 'hidden',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <ShareIcon size={12} color={COLORS.mintSoft} />
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>Shared links</span>
                <span
                  style={{
                    fontSize: 10,
                    fontFamily: FONT_MONO,
                    padding: '1px 6px',
                    borderRadius: 999,
                    backgroundColor: 'rgba(45, 212, 191, 0.12)',
                    color: COLORS.mintText,
                  }}
                >
                  {sharedLinks.length}
                </span>
              </div>
              <span style={{ fontSize: 10.5, color: COLORS.textDim }}>All →</span>
            </div>

            {sharedLinks.map((link) => {
              const alpha = link.entering ?? 1;
              return (
                <div
                  key={link.id}
                  style={{
                    opacity: alpha,
                    transform: `translateY(${(1 - alpha) * 8}px)`,
                    padding: '7px 8px',
                    borderRadius: 8,
                    backgroundColor: 'rgba(255, 255, 255, 0.03)',
                    border: link.copied
                      ? `1px solid ${COLORS.borderMint}`
                      : `1px solid ${COLORS.borderSubtle}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: COLORS.textPrimary,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {link.name}
                    </div>
                    <div style={{ fontSize: 10, color: COLORS.textDim, fontFamily: FONT_MONO }}>
                      {link.meta}
                    </div>
                  </div>
                  <div
                    style={{
                      padding: '4px 9px',
                      borderRadius: 6,
                      backgroundColor: link.copied
                        ? 'rgba(45, 212, 191, 0.16)'
                        : 'rgba(255, 255, 255, 0.06)',
                      border: link.copied
                        ? `1px solid ${COLORS.borderMint}`
                        : `1px solid ${COLORS.borderSubtle}`,
                      fontSize: 10.5,
                      fontWeight: 600,
                      color: link.copied ? COLORS.mintSoft : COLORS.textPrimary,
                      flexShrink: 0,
                    }}
                  >
                    {link.copied ? 'Copied' : 'Copy'}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Rail footer */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              fontSize: 10.5,
              color: COLORS.textDim,
              paddingTop: 2,
            }}
          >
            <LockIcon size={11} />
            <span>End-to-end encrypted</span>
          </div>
        </div>

        {overlayChildren}
      </div>
    </div>
  );
};

export interface AttachmentBubbleProps {
  direction: 'incoming' | 'outgoing';
  senderLabel?: string;
  timeLabel: string;
  ext: 'MOV' | 'HEIC' | 'JPG' | 'PDF' | 'ZIP';
  filename: string;
  sizeLabel: string;
  shared?: boolean;
  highlight?: boolean;
  convertedSubtext?: string;
  completed?: boolean;
  opacity?: number;
  translateY?: number;
  scale?: number;
  showMenu?: boolean;
  highlightedMenuItem?: string;
  menuHighlightProgress?: number;
}

const BADGE_TONES: Record<
  AttachmentBubbleProps['ext'],
  { color: string; bg: string; border: string }
> = {
  MOV: {
    color: '#93c5fd',
    bg: 'rgba(59, 130, 246, 0.12)',
    border: 'rgba(96, 165, 250, 0.25)',
  },
  HEIC: {
    color: '#99f6e4',
    bg: 'rgba(20, 184, 166, 0.12)',
    border: 'rgba(45, 212, 191, 0.26)',
  },
  JPG: {
    color: '#6ee7b7',
    bg: 'rgba(16, 185, 129, 0.14)',
    border: 'rgba(52, 211, 153, 0.3)',
  },
  PDF: {
    color: '#fca5a5',
    bg: 'rgba(239, 68, 68, 0.12)',
    border: 'rgba(248, 113, 113, 0.26)',
  },
  ZIP: {
    color: '#fcd34d',
    bg: 'rgba(245, 158, 11, 0.12)',
    border: 'rgba(251, 191, 36, 0.26)',
  },
};

export const AttachmentBubble: React.FC<AttachmentBubbleProps> = ({
  direction,
  senderLabel,
  timeLabel,
  ext,
  filename,
  sizeLabel,
  shared = false,
  highlight = false,
  convertedSubtext,
  completed = false,
  opacity = 1,
  translateY = 0,
  scale = 1,
  showMenu = false,
  highlightedMenuItem,
}) => {
  const tone = BADGE_TONES[ext];
  const isIncoming = direction === 'incoming';

  const menuItems = [
    'Preview',
    'Save to Lyga',
    'Download copy',
    'Save as JPG',
    'Share',
    'Pin',
    'Delete',
  ];

  return (
    <div
      style={{
        display: 'flex',
        justifyContent: isIncoming ? 'flex-start' : 'flex-end',
        alignItems: 'center',
        gap: 8,
        opacity,
        transform: `translateY(${translateY}px) scale(${scale})`,
        transformOrigin: isIncoming ? 'bottom left' : 'bottom right',
        position: 'relative',
      }}
    >
      <div
        style={{
          maxWidth: 360,
          minWidth: 270,
          backgroundColor: isIncoming ? COLORS.bgIncoming : COLORS.bgOutgoing,
          border: highlight
            ? `1px solid ${COLORS.mintBright}`
            : isIncoming
              ? `1px solid ${COLORS.borderSubtle}`
              : `1px solid ${COLORS.borderOutgoing}`,
          boxShadow: highlight
            ? '0 0 0 2px rgba(45, 212, 191, 0.18), 0 12px 28px rgba(0,0,0,0.35)'
            : 'none',
          borderRadius: isIncoming ? '14px 14px 14px 4px' : '14px 14px 4px 14px',
          padding: '10px 13px',
          display: 'flex',
          flexDirection: 'column',
          gap: 7,
        }}
      >
        {/* Meta row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
          {senderLabel && (
            <span style={{ fontWeight: 600, color: COLORS.peerBlue }}>{senderLabel}</span>
          )}
          {senderLabel && <span style={{ color: COLORS.textDim }}>·</span>}
          <span style={{ color: COLORS.textMuted }}>{timeLabel}</span>
          {shared && (
            <span
              style={{
                marginLeft: 4,
                padding: '1px 7px',
                borderRadius: 999,
                backgroundColor: 'rgba(45, 212, 191, 0.14)',
                border: '1px solid rgba(45, 212, 191, 0.30)',
                color: COLORS.mintSoft,
                fontSize: 10,
                fontWeight: 600,
              }}
            >
              Shared
            </span>
          )}
        </div>

        {/* Compact attachment card */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 11,
          }}
        >
          <div
            style={{
              width: 36,
              height: 38,
              borderRadius: 9,
              backgroundColor: tone.bg,
              border: `1px solid ${tone.border}`,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <span
              style={{
                fontFamily: FONT_MONO,
                fontSize: 9.5,
                fontWeight: 700,
                color: tone.color,
                letterSpacing: '0.02em',
              }}
            >
              {ext}
            </span>
          </div>

          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                fontSize: 13.5,
                fontWeight: 700,
                color: COLORS.textPrimary,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {filename}
            </div>
            <div
              style={{
                fontSize: 11,
                fontFamily: FONT_MONO,
                color: COLORS.textMuted,
              }}
            >
              {sizeLabel}
            </div>
          </div>

          <div
            style={{
              width: 26,
              height: 26,
              borderRadius: 7,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: COLORS.mintSoft,
              flexShrink: 0,
            }}
          >
            {completed ? <CheckIcon size={15} /> : <DownloadIcon size={15} />}
          </div>
        </div>

        {convertedSubtext && (
          <div
            style={{
              marginTop: 2,
              padding: '5px 8px',
              borderRadius: 8,
              backgroundColor: 'rgba(16, 185, 129, 0.14)',
              border: '1px solid rgba(52, 211, 153, 0.35)',
              color: '#6ee7b7',
              fontSize: 11,
              fontFamily: FONT_MONO,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <CheckIcon size={12} />
            <span>{convertedSubtext}</span>
          </div>
        )}
      </div>

      {/* Hover action icons */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          color: COLORS.textDim,
          position: 'relative',
        }}
      >
        <div
          style={{
            width: 24,
            height: 24,
            borderRadius: 6,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <ShareIcon size={13} color={COLORS.textMuted} />
        </div>
        <div
          style={{
            width: 24,
            height: 24,
            borderRadius: 6,
            backgroundColor: showMenu ? 'rgba(255,255,255,0.08)' : 'transparent',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: showMenu ? COLORS.textPrimary : COLORS.textMuted,
            fontWeight: 700,
            fontSize: 14,
            letterSpacing: 1,
          }}
        >
          ⋯
        </div>

        {showMenu && (
          <div
            style={{
              position: 'absolute',
              left: 56,
              top: -8,
              width: 158,
              backgroundColor: COLORS.bgPopover,
              border: `1px solid ${COLORS.borderStrong}`,
              borderRadius: 11,
              padding: 5,
              boxShadow: '0 18px 40px rgba(0, 0, 0, 0.55)',
              zIndex: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
            }}
          >
            {menuItems.map((item) => {
              const isHot = item === highlightedMenuItem;
              return (
                <div
                  key={item}
                  style={{
                    padding: '6px 9px',
                    borderRadius: 7,
                    backgroundColor: isHot ? 'rgba(45, 212, 191, 0.16)' : 'transparent',
                    color:
                      item === 'Delete'
                        ? '#f87171'
                        : isHot
                          ? COLORS.mintSoft
                          : COLORS.textSecondary,
                    fontSize: 11.5,
                    fontWeight: isHot ? 700 : 500,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span>{item}</span>
                  {item === 'Save as JPG' && (
                    <span
                      style={{
                        fontSize: 9.5,
                        fontFamily: FONT_MONO,
                        color: COLORS.mintBright,
                      }}
                    >
                      Local
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export interface TextBubbleProps {
  direction: 'incoming' | 'outgoing';
  senderLabel?: string;
  timeLabel: string;
  text: string;
  mono?: boolean;
  opacity?: number;
  translateY?: number;
}

export const TextBubble: React.FC<TextBubbleProps> = ({
  direction,
  senderLabel,
  timeLabel,
  text,
  mono = false,
  opacity = 1,
  translateY = 0,
}) => {
  const isIncoming = direction === 'incoming';
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: isIncoming ? 'flex-start' : 'flex-end',
        opacity,
        transform: `translateY(${translateY}px)`,
      }}
    >
      <div
        style={{
          maxWidth: 340,
          backgroundColor: isIncoming ? COLORS.bgIncoming : COLORS.bgOutgoing,
          border: isIncoming
            ? `1px solid ${COLORS.borderSubtle}`
            : `1px solid ${COLORS.borderOutgoing}`,
          borderRadius: isIncoming ? '14px 14px 14px 4px' : '14px 14px 4px 14px',
          padding: '10px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
          {senderLabel && (
            <span style={{ fontWeight: 600, color: COLORS.peerBlue }}>{senderLabel}</span>
          )}
          <span style={{ color: COLORS.textMuted }}>{timeLabel}</span>
        </div>
        <div
          style={{
            fontSize: mono ? 12.5 : 13.5,
            fontFamily: mono ? FONT_MONO : FONT_SANS,
            color: COLORS.textPrimary,
            lineHeight: 1.45,
          }}
        >
          {text}
        </div>
      </div>
    </div>
  );
};

export interface AnimatedCursorProps {
  x: number;
  y: number;
  clickFrame?: number;
  frame: number;
  visible?: boolean;
}

export const AnimatedCursor: React.FC<AnimatedCursorProps> = ({
  x,
  y,
  clickFrame,
  frame,
  visible = true,
}) => {
  if (!visible) return null;

  const sinceClick = typeof clickFrame === 'number' ? frame - clickFrame : -1;
  const isClicking = sinceClick >= 0 && sinceClick <= 14;
  const pressScale =
    sinceClick >= 0 && sinceClick <= 8
      ? interpolate(sinceClick, [0, 3, 8], [1, 0.84, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 1;

  const rippleRadius =
    sinceClick >= 0 && sinceClick <= 18
      ? interpolate(sinceClick, [0, 18], [6, 34], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
          easing: Easing.out(Easing.cubic),
        })
      : 0;
  const rippleOpacity =
    sinceClick >= 0 && sinceClick <= 18
      ? interpolate(sinceClick, [0, 4, 18], [0, 0.75, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 0;

  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        pointerEvents: 'none',
        zIndex: 50,
      }}
    >
      {isClicking && rippleOpacity > 0 && (
        <div
          style={{
            position: 'absolute',
            left: -rippleRadius,
            top: -rippleRadius,
            width: rippleRadius * 2,
            height: rippleRadius * 2,
            borderRadius: '50%',
            border: `2px solid ${COLORS.mintSoft}`,
            opacity: rippleOpacity,
          }}
        />
      )}
      <svg
        width={28}
        height={28}
        viewBox="0 0 24 24"
        style={{
          transform: `scale(${pressScale})`,
          transformOrigin: '2px 2px',
          filter: 'drop-shadow(0 4px 10px rgba(0, 0, 0, 0.55))',
        }}
      >
        <path
          d="M4 2.5L20 11.5L12.5 13.5L9.5 21L4 2.5Z"
          fill="#ffffff"
          stroke="#0a0f0e"
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
};

export interface CaptionPillProps {
  text: string;
  accent?: string;
  opacity?: number;
}

export const CaptionPill: React.FC<CaptionPillProps> = ({ text, accent, opacity = 1 }) => {
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 16,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
        opacity,
        zIndex: 60,
      }}
    >
      <div
        style={{
          padding: '8px 17px',
          borderRadius: 999,
          backgroundColor: 'rgba(10, 15, 14, 0.90)',
          border: '1px solid rgba(94, 234, 212, 0.30)',
          boxShadow: '0 10px 30px rgba(0, 0, 0, 0.45)',
          fontSize: 13.5,
          fontWeight: 600,
          color: '#f8fafc',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
        }}
      >
        {accent && <span style={{ color: COLORS.mintSoft }}>{accent}</span>}
        <span>{text}</span>
      </div>
    </div>
  );
};

export interface RealAppStageProps {
  videoPath: string;
  startFrame: number;
  camScale?: number;
  camX?: number;
  camY?: number;
  captionAccent?: string;
  captionText?: string;
  captionOpacity?: number;
  windowOverlay?: React.ReactNode;
  stageOverlay?: React.ReactNode;
}

export const DUAL_PHONE_LEFT = 54;
export const DUAL_PHONE_TOP = 98;
export const DUAL_PHONE_SCREEN_W = 390;
export const DUAL_PHONE_SCREEN_H = 844;
export const DUAL_PHONE_BEZEL = 10;
export const DUAL_PHONE_TOP_STRIP = 18;
export const DUAL_PHONE_OUTER_W = DUAL_PHONE_SCREEN_W + DUAL_PHONE_BEZEL * 2;

export const DUAL_DESKTOP_LEFT = 520;
export const DUAL_DESKTOP_TOP = 132;
export const DUAL_DESKTOP_CHROME_H = 38;
export const DUAL_DESKTOP_W = 1352;
export const DUAL_DESKTOP_H = 760;

export interface DualDeviceStepPill {
  id: string;
  label: string;
  active: boolean;
  done?: boolean;
}

export interface DualDeviceStageProps {
  desktopVideoPath: string;
  phoneVideoPath: string;
  desktopStartFrame: number;
  phoneStartFrame: number;
  playbackRate?: number;
  camScale?: number;
  camX?: number;
  camY?: number;
  beamProgress?: number; // 0 = idle, >0 = glowing encrypted beam between phone & browser
  stepPills?: DualDeviceStepPill[];
  desktopOverlay?: React.ReactNode;
  phoneOverlay?: React.ReactNode;
  devicesOverlay?: React.ReactNode; // rendered inside CameraFrame over Phone/Desktop/Bridge
  stageOverlay?: React.ReactNode; // rendered outside CameraFrame (pinned to 1920x1080)
  endFrameProgress?: number; // 0..1 fade-in for 12-15s end card
  endFrameContentOpacity?: number; // allows fading text smoothly before loop wrap
  introFadeOpacity?: number; // 0..1 black/mineral veil for clean loop start
}

export const DualDeviceStage: React.FC<DualDeviceStageProps> = ({
  desktopVideoPath,
  phoneVideoPath,
  desktopStartFrame,
  phoneStartFrame,
  playbackRate = 1,
  camScale = 1,
  camX = 0,
  camY = 0,
  beamProgress = 0,
  stepPills,
  desktopOverlay,
  phoneOverlay,
  devicesOverlay,
  stageOverlay,
  endFrameProgress = 0,
  endFrameContentOpacity = 1,
  introFadeOpacity = 0,
}) => {
  const PHONE_SCREEN_W = DUAL_PHONE_SCREEN_W;
  const PHONE_SCREEN_H = DUAL_PHONE_SCREEN_H;
  const PHONE_LEFT = DUAL_PHONE_LEFT;
  const PHONE_TOP = DUAL_PHONE_TOP;
  const PHONE_BEZEL = DUAL_PHONE_BEZEL;
  const PHONE_TOP_STRIP = DUAL_PHONE_TOP_STRIP;
  const PHONE_OUTER_W = DUAL_PHONE_OUTER_W;

  const DESKTOP_LEFT = DUAL_DESKTOP_LEFT;
  const DESKTOP_CHROME_H = DUAL_DESKTOP_CHROME_H;
  const DESKTOP_TOP = DUAL_DESKTOP_TOP;

  const BRIDGE_LEFT = PHONE_LEFT + PHONE_OUTER_W; // 464
  const BRIDGE_WIDTH = DESKTOP_LEFT - BRIDGE_LEFT; // 56
  const BRIDGE_Y = 532;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: '#071110',
        backgroundImage: [
          'radial-gradient(ellipse 74% 62% at 62% 46%, rgba(20, 184, 166, 0.22), transparent 68%)',
          'radial-gradient(ellipse 48% 58% at 18% 54%, rgba(56, 189, 248, 0.12), transparent 65%)',
          'linear-gradient(155deg, #0b1c1a 0%, #060d0c 58%, #040807 100%)',
        ].join(', '),
        fontFamily: FONT_SANS,
        color: COLORS.textPrimary,
        overflow: 'hidden',
      }}
    >
      <style>
        {`
          @import url('https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap');
          * { box-sizing: border-box; }
        `}
      </style>

      {/* Subtle studio dot grid */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage:
            'radial-gradient(rgba(148, 163, 184, 0.12) 1px, transparent 1px)',
          backgroundSize: '28px 28px',
          opacity: 0.35,
          pointerEvents: 'none',
        }}
      />

      {/* Auto-zooming Screen-Studio Camera wrapping Phone + Bridge + Desktop */}
      <CameraFrame scale={camScale} x={camX} y={camY}>
      {/* Left Device: Real Phone (390x844 capture) */}
      <div
        style={{
          position: 'absolute',
          left: PHONE_LEFT,
          top: PHONE_TOP,
          width: PHONE_OUTER_W,
          padding: `${PHONE_BEZEL}px`,
          borderRadius: 44,
          backgroundColor: '#121918',
          border: '1.5px solid rgba(255, 255, 255, 0.18)',
          boxShadow:
            '0 34px 80px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(94, 234, 212, 0.10), inset 0 1px 0 rgba(255,255,255,0.12)',
          zIndex: 10,
        }}
      >
        {/* Minimal speaker/camera pill above phone viewport */}
        <div
          style={{
            height: PHONE_TOP_STRIP,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '0 16px 4px',
          }}
        >
          <div
            style={{
              width: 64,
              height: 10,
              borderRadius: 999,
              backgroundColor: '#060a09',
              border: '1px solid rgba(255,255,255,0.08)',
            }}
          />
        </div>

        <div
          style={{
            position: 'relative',
            width: PHONE_SCREEN_W,
            height: PHONE_SCREEN_H,
            borderRadius: 32,
            overflow: 'hidden',
            backgroundColor: COLORS.bgCanvas,
            border: '1px solid rgba(255, 255, 255, 0.08)',
          }}
        >
          <OffthreadVideo
            src={staticFile(phoneVideoPath)}
            startFrom={phoneStartFrame}
            playbackRate={playbackRate}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
            }}
          />
          {phoneOverlay}
        </div>
      </div>

      {/* Encrypted Transfer Bridge connecting Phone -> Desktop Browser */}
      <div
        style={{
          position: 'absolute',
          left: BRIDGE_LEFT,
          top: BRIDGE_Y - 26,
          width: BRIDGE_WIDTH,
          height: 52,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 25,
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 4,
            right: 4,
            top: '50%',
            height: 2,
            marginTop: -1,
            background:
              beamProgress > 0.02
                ? `linear-gradient(90deg, rgba(125,211,252,0.3), rgba(94,234,212,${0.95 * beamProgress}), rgba(45,212,191,0.4))`
                : 'rgba(255, 255, 255, 0.14)',
            boxShadow:
              beamProgress > 0.02 ? `0 0 18px rgba(94, 234, 212, ${0.75 * beamProgress})` : 'none',
          }}
        />
        {beamProgress > 0.02 && (
          <div
            style={{
              position: 'absolute',
              left: 4 + (BRIDGE_WIDTH - 18) * ((beamProgress * 2.2) % 1),
              top: '50%',
              width: 10,
              height: 10,
              marginTop: -5,
              borderRadius: '50%',
              backgroundColor: '#99f6e4',
              boxShadow: '0 0 16px #5eead4, 0 0 28px #14b8a6',
            }}
          />
        )}
        <div
          style={{
            position: 'relative',
            padding: '5px 10px',
            borderRadius: 999,
            backgroundColor: '#0b1413',
            border:
              beamProgress > 0.02
                ? '1px solid rgba(94, 234, 212, 0.72)'
                : '1px solid rgba(255, 255, 255, 0.16)',
            boxShadow:
              beamProgress > 0.02
                ? '0 0 24px rgba(45, 212, 191, 0.36)'
                : '0 6px 16px rgba(0, 0, 0, 0.45)',
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            color: beamProgress > 0.02 ? COLORS.mintSoft : '#94a3b8',
            fontFamily: FONT_MONO,
            fontSize: 11,
            fontWeight: 700,
          }}
        >
          <span>→</span>
        </div>
      </div>

      {/* Right Device: Full Uncropped Desktop Browser (1440x810 capture rendered at 1344x756) */}
      <div
        style={{
          position: 'absolute',
          left: DESKTOP_LEFT,
          top: DESKTOP_TOP,
          width: DUAL_DESKTOP_W,
          borderRadius: 18,
          overflow: 'hidden',
          backgroundColor: COLORS.bgCanvas,
          border: '1px solid rgba(255, 255, 255, 0.16)',
          boxShadow:
            '0 36px 96px rgba(0, 0, 0, 0.78), 0 0 0 1px rgba(94, 234, 212, 0.08)',
          zIndex: 10,
        }}
      >
        {/* Minimal browser chrome */}
        <div
          style={{
            height: DESKTOP_CHROME_H,
            backgroundColor: '#0f1615',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            padding: '0 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ width: 10, height: 10, borderRadius: '50%', backgroundColor: '#ef4444', opacity: 0.72 }} />
            <span style={{ width: 10, height: 10, borderRadius: '50%', backgroundColor: '#f59e0b', opacity: 0.72 }} />
            <span style={{ width: 10, height: 10, borderRadius: '50%', backgroundColor: '#10b981', opacity: 0.72 }} />
          </div>

          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              padding: '4px 18px',
              borderRadius: 999,
              backgroundColor: '#090e0d',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              fontFamily: FONT_MONO,
              fontSize: 12,
              color: '#cbd5e1',
            }}
          >
            <span style={{ color: COLORS.mintSoft, display: 'inline-flex' }}>
              <LockIcon size={12} />
            </span>
            <span>uselyga.com/app</span>
          </div>

          <span style={{ width: 44 }} />
        </div>

        <div
          style={{
            position: 'relative',
            width: DUAL_DESKTOP_W,
            height: DUAL_DESKTOP_H,
            backgroundColor: COLORS.bgCanvas,
          }}
        >
          <OffthreadVideo
            src={staticFile(desktopVideoPath)}
            startFrom={desktopStartFrame}
            playbackRate={playbackRate}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'contain',
              display: 'block',
            }}
          />
          {desktopOverlay}
        </div>
      </div>

      {devicesOverlay}
      </CameraFrame>

      {stageOverlay}

      {/* Clean 12-15s looping end frame */}
      {endFrameProgress > 0.01 && (
        <AbsoluteFill
          style={{
            backgroundColor: `rgba(6, 11, 10, ${0.96 * endFrameProgress})`,
            backgroundImage:
              'radial-gradient(ellipse 64% 52% at 50% 48%, rgba(20, 184, 166, 0.20), transparent 72%)',
            backdropFilter: 'blur(12px)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 24,
            opacity: endFrameProgress,
            zIndex: 70,
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 20,
              opacity: endFrameContentOpacity,
              transform: `translateY(${(1 - endFrameProgress) * 18}px)`,
            }}
          >
            <div
              style={{
                width: 68,
                height: 68,
                borderRadius: 18,
                backgroundColor: 'rgba(20, 184, 166, 0.12)',
                border: '1px solid rgba(94, 234, 212, 0.34)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 0 42px rgba(45, 212, 191, 0.24)',
              }}
            >
              <svg width={36} height={36} viewBox="48 48 160 178" fill="none" aria-hidden="true">
                <path
                  d="M64 94L92 66v116h100l-28 28"
                  stroke={COLORS.mintBright}
                  strokeWidth={18}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>

            <div
              style={{
                fontSize: 64,
                fontWeight: 800,
                letterSpacing: '-0.03em',
                color: '#f8fafc',
                textAlign: 'center',
                lineHeight: 1.08,
              }}
            >
              Full resolution. Zero desktop install.
            </div>

            <div
              style={{
                fontSize: 24,
                fontWeight: 500,
                color: '#99f6e4',
                textAlign: 'center',
                letterSpacing: '-0.01em',
              }}
            >
              End-to-end encrypted · Phone to browser · uselyga.com
            </div>
          </div>
        </AbsoluteFill>
      )}

      {/* Seamless loop fade veil for first ~0.3s */}
      {introFadeOpacity > 0.01 && (
        <AbsoluteFill
          style={{
            backgroundColor: '#060b0a',
            opacity: introFadeOpacity,
            pointerEvents: 'none',
            zIndex: 80,
          }}
        />
      )}
    </AbsoluteFill>
  );
};

export const RealAppStage: React.FC<RealAppStageProps> = ({
  videoPath,
  startFrame,
  camScale = 1,
  camX = 0,
  camY = 0,
  captionAccent,
  captionText,
  captionOpacity = 1,
  windowOverlay,
  stageOverlay,
}) => {
  return (
    <LygaBackdrop>
      <CameraFrame scale={camScale} x={camX} y={camY}>
        <div
          style={{
            position: 'absolute',
            left: 80,
            top: 34,
            width: 1120,
            height: 630,
            borderRadius: 16,
            overflow: 'hidden',
            backgroundColor: COLORS.bgCanvas,
            border: `1px solid ${COLORS.borderStrong}`,
            boxShadow:
              '0 32px 84px rgba(2, 12, 11, 0.72), 0 0 0 1px rgba(94, 234, 212, 0.10)',
          }}
        >
          <OffthreadVideo
            src={staticFile(videoPath)}
            startFrom={startFrame}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
            }}
          />
          {windowOverlay}
        </div>
      </CameraFrame>

      {stageOverlay}

      {captionText && (
        <CaptionPill accent={captionAccent} text={captionText} opacity={captionOpacity} />
      )}
    </LygaBackdrop>
  );
};

/* Minimal inline icons */
function SearchIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.35-4.35" strokeLinecap="round" />
    </svg>
  );
}

function LockIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

function LaptopIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M2 20h20" strokeLinecap="round" />
    </svg>
  );
}

export function PhoneIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
      <rect x="6" y="2" width="12" height="20" rx="2" />
      <path d="M12 18h.01" strokeLinecap="round" />
    </svg>
  );
}

function DownloadIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <path d="M12 3v12m0 0l-4-4m4 4l4-4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 19h16" strokeLinecap="round" />
    </svg>
  );
}

function CheckIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
      <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ShareIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="M8.59 13.51l6.83 3.98M15.41 6.51l-6.82 3.98" />
    </svg>
  );
}
