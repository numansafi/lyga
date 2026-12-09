import React from 'react';
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, FONT_MONO, FONT_SANS, PhoneIcon } from './LygaStage';

export interface NormalizedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const WINDOW_W = 1120;
export const WINDOW_H = 630;
export const WINDOW_LEFT = 80;
export const WINDOW_TOP = 34;

export function computeCameraToBox(box: NormalizedBox, scale: number) {
  const px = WINDOW_LEFT + (box.x + box.width / 2) * WINDOW_W;
  const py = WINDOW_TOP + (box.y + box.height / 2) * WINDOW_H;
  const maxTx = Math.max(40, (scale - 1) * (WINDOW_W * 0.5) + 40);
  const maxTy = Math.max(25, (scale - 1) * (WINDOW_H * 0.5) + 25);
  const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  return {
    scale,
    x: clamp((640 - px) * scale, maxTx),
    y: clamp((345 - py) * scale, maxTy),
  };
}

export interface SpotlightOverlayProps {
  box: NormalizedBox;
  /** 0 = hidden, 1 = active spotlight */
  progress: number;
  borderRadius?: number;
  id?: string;
  width?: number;
  height?: number;
}

export const SpotlightOverlay: React.FC<SpotlightOverlayProps> = ({
  box,
  progress,
  borderRadius = 14,
  id = 'spotlight-mask',
  width = WINDOW_W,
  height = WINDOW_H,
}) => {
  const frame = useCurrentFrame();
  if (progress <= 0.01) return null;

  const rx = box.x * width;
  const ry = box.y * height;
  const rw = box.width * width;
  const rh = box.height * height;

  // Subtle breathing glow on the active mint border
  const pulse = 0.72 + 0.28 * Math.sin(frame * 0.16);

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        opacity: progress,
        zIndex: 20,
      }}
    >
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        style={{ display: 'block', width: '100%', height: '100%' }}
      >
        <defs>
          <mask id={id}>
            <rect x={0} y={0} width={width} height={height} fill="white" />
            <rect
              x={rx}
              y={ry}
              width={rw}
              height={rh}
              rx={borderRadius}
              ry={borderRadius}
              fill="black"
            />
          </mask>
        </defs>
        <rect
          x={0}
          y={0}
          width={width}
          height={height}
          fill="rgba(3, 12, 11, 0.52)"
          mask={`url(#${id})`}
        />
      </svg>

      {/* Crisp animated mint focus ring around cutout */}
      <div
        style={{
          position: 'absolute',
          left: rx,
          top: ry,
          width: rw,
          height: rh,
          borderRadius,
          border: `1.5px solid rgba(94, 234, 212, ${0.85 * pulse})`,
          boxShadow: `0 0 28px rgba(45, 212, 191, ${0.38 * pulse}), inset 0 0 12px rgba(94, 234, 212, 0.12)`,
        }}
      />
    </div>
  );
};

export interface CalloutBadgeProps {
  left: number;
  top: number;
  startFrame: number;
  endFrame?: number;
  label: string;
  sublabel?: string;
  align?: 'left' | 'right' | 'center';
  size?: 'md' | 'lg';
}

export const CalloutBadge: React.FC<CalloutBadgeProps> = ({
  left,
  top,
  startFrame,
  endFrame,
  label,
  sublabel,
  align = 'left',
  size = 'md',
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  if (frame < startFrame) return null;
  if (typeof endFrame === 'number' && frame > endFrame + 12) return null;

  const enter = spring({
    frame: frame - startFrame,
    fps,
    config: { damping: 14, stiffness: 185 },
  });
  const exit =
    typeof endFrame === 'number'
      ? interpolate(frame, [endFrame, endFrame + 10], [1, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 1;

  const opacity = enter * exit;
  if (opacity <= 0.01) return null;

  const shiftX = align === 'center' ? '-50%' : align === 'right' ? '-100%' : '0%';
  const isLg = size === 'lg';

  return (
    <div
      style={{
        position: 'absolute',
        left,
        top,
        transform: `translate(${shiftX}, ${(1 - enter) * 10}px) scale(${0.92 + enter * 0.08})`,
        opacity,
        padding: isLg ? '10px 15px' : '7px 12px',
        borderRadius: isLg ? 13 : 11,
        backgroundColor: 'rgba(9, 17, 16, 0.94)',
        border: '1px solid rgba(94, 234, 212, 0.52)',
        boxShadow: '0 14px 32px rgba(0, 0, 0, 0.52), 0 0 18px rgba(45, 212, 191, 0.16)',
        display: 'inline-flex',
        alignItems: 'center',
        gap: isLg ? 10 : 8,
        zIndex: 35,
        pointerEvents: 'none',
        whiteSpace: 'nowrap',
      }}
    >
      <span
        style={{
          width: isLg ? 9 : 7,
          height: isLg ? 9 : 7,
          borderRadius: '50%',
          backgroundColor: COLORS.mintSoft,
          boxShadow: '0 0 10px #5eead4',
          flexShrink: 0,
        }}
      />
      <div style={{ display: 'flex', flexDirection: 'column', gap: isLg ? 2 : 1 }}>
        <span
          style={{
            fontFamily: FONT_SANS,
            fontSize: isLg ? 15 : 12,
            fontWeight: 700,
            color: '#f8fafc',
            lineHeight: 1.15,
          }}
        >
          {label}
        </span>
        {sublabel && (
          <span
            style={{
              fontFamily: FONT_MONO,
              fontSize: isLg ? 12 : 10,
              fontWeight: 500,
              color: COLORS.mintSoft,
              lineHeight: 1.15,
            }}
          >
            {sublabel}
          </span>
        )}
      </div>
    </div>
  );
};

export const QrScanLine: React.FC<{
  box: NormalizedBox;
  progress: number;
  width?: number;
  height?: number;
}> = ({ box, progress, width = WINDOW_W, height = WINDOW_H }) => {
  const frame = useCurrentFrame();
  if (progress <= 0.02) return null;

  const rx = box.x * width + 18;
  const ry = box.y * height + 18;
  const rw = Math.max(40, box.width * width - 36);
  const rh = Math.max(60, box.height * height * 0.66);
  const sweep = 0.5 - 0.5 * Math.cos((frame * Math.PI) / 22);
  const lineY = ry + sweep * rh;

  return (
    <div
      style={{
        position: 'absolute',
        left: rx,
        top: lineY,
        width: rw,
        height: 3,
        borderRadius: 999,
        background: 'linear-gradient(90deg, transparent 0%, #5eead4 25%, #99f6e4 50%, #5eead4 75%, transparent 100%)',
        boxShadow: '0 0 16px rgba(94, 234, 212, 0.9), 0 0 32px rgba(20, 184, 166, 0.65)',
        opacity: progress,
        pointerEvents: 'none',
        zIndex: 24,
      }}
    />
  );
};

interface PayoffShellProps {
  startFrame: number;
  endFrame?: number;
  left?: number;
  right?: number;
  bottom?: number;
  top?: number;
  children: React.ReactNode;
}

const PayoffShell: React.FC<PayoffShellProps> = ({
  startFrame,
  endFrame,
  left,
  right,
  bottom,
  top,
  children,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  if (frame < startFrame) return null;
  if (typeof endFrame === 'number' && frame > endFrame + 14) return null;

  const enter = spring({
    frame: frame - startFrame,
    fps,
    config: { damping: 14, stiffness: 165 },
  });
  const exit =
    typeof endFrame === 'number'
      ? interpolate(frame, [endFrame, endFrame + 12], [1, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 1;
  const opacity = enter * exit;
  if (opacity <= 0.01) return null;

  return (
    <div
      style={{
        position: 'absolute',
        left,
        right,
        bottom,
        top,
        opacity,
        transform: `translateY(${(1 - enter) * 16}px) scale(${0.94 + enter * 0.06})`,
        padding: '11px 15px',
        borderRadius: 14,
        backgroundColor: 'rgba(10, 18, 17, 0.94)',
        border: '1px solid rgba(94, 234, 212, 0.42)',
        boxShadow:
          '0 22px 48px rgba(2, 12, 11, 0.65), 0 0 26px rgba(45, 212, 191, 0.18)',
        display: 'flex',
        alignItems: 'center',
        gap: 11,
        zIndex: 55,
        pointerEvents: 'none',
      }}
    >
      {children}
    </div>
  );
};

export const PhoneTransferCard: React.FC<{ startFrame: number; endFrame: number }> = ({
  startFrame,
  endFrame,
}) => {
  const frame = useCurrentFrame();
  const pct = interpolate(frame, [startFrame, endFrame - 6], [14, 100], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  return (
    <PayoffShell startFrame={startFrame} endFrame={endFrame} left={36} bottom={70}>
      <div
        style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          backgroundColor: 'rgba(125, 211, 252, 0.14)',
          border: '1px solid rgba(125, 211, 252, 0.36)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <PhoneIcon size={16} color={COLORS.peerBlue} />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 215 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: '#f8fafc' }}>
            My Phone → My Lyga
          </span>
          <span style={{ fontFamily: FONT_MONO, fontSize: 11, color: COLORS.mintSoft }}>
            {Math.round(pct)}%
          </span>
        </div>
        <div style={{ fontFamily: FONT_MONO, fontSize: 10.5, color: COLORS.peerBlue }}>
          IMG_4092.MOV · AES-256 encrypted
        </div>
        <div
          style={{
            height: 4,
            borderRadius: 999,
            backgroundColor: 'rgba(255, 255, 255, 0.10)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              height: '100%',
              width: `${pct}%`,
              backgroundColor: COLORS.mintBright,
              borderRadius: 999,
            }}
          />
        </div>
      </div>
    </PayoffShell>
  );
};

export const HeicPayoffCard: React.FC<{ startFrame: number; endFrame?: number }> = ({
  startFrame,
  endFrame,
}) => {
  return (
    <PayoffShell startFrame={startFrame} endFrame={endFrame} right={38} bottom={72}>
      <div
        style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          backgroundColor: 'rgba(16, 185, 129, 0.16)',
          border: '1px solid rgba(52, 211, 153, 0.42)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#6ee7b7',
          flexShrink: 0,
        }}
      >
        <CheckSvg />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <span
            style={{
              fontFamily: FONT_MONO,
              fontSize: 11,
              color: COLORS.textMuted,
              textDecoration: 'line-through',
            }}
          >
            Studio_Shot.HEIC
          </span>
          <span style={{ color: COLORS.mintSoft, fontSize: 12 }}>→</span>
          <span style={{ fontFamily: FONT_MONO, fontSize: 12.5, fontWeight: 700, color: '#6ee7b7' }}>
            Studio_Shot.jpg
          </span>
        </div>
        <span style={{ fontSize: 11, color: COLORS.textSecondary }}>
          Saved locally · Zero re-upload
        </span>
      </div>
    </PayoffShell>
  );
};

export const FolderPayoffCard: React.FC<{ startFrame: number; endFrame?: number }> = ({
  startFrame,
  endFrame,
}) => {
  return (
    <PayoffShell startFrame={startFrame} endFrame={endFrame} left={38} bottom={72}>
      <div
        style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          backgroundColor: 'rgba(20, 184, 166, 0.16)',
          border: '1px solid rgba(45, 212, 191, 0.42)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: COLORS.mintSoft,
          flexShrink: 0,
        }}
      >
        <FolderSvg />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div style={{ fontFamily: FONT_MONO, fontSize: 12, fontWeight: 700, color: '#f8fafc' }}>
          PC / Lyga / <span style={{ color: COLORS.mintSoft }}>IMG_4092.MOV</span>
        </div>
        <span style={{ fontSize: 11, color: COLORS.textSecondary }}>
          Written straight to disk · Original 4K
        </span>
      </div>
    </PayoffShell>
  );
};

export const ShareKeyPayoffCard: React.FC<{ startFrame: number; endFrame?: number }> = ({
  startFrame,
  endFrame,
}) => {
  return (
    <PayoffShell startFrame={startFrame} endFrame={endFrame} left={38} bottom={72}>
      <div
        style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          backgroundColor: 'rgba(20, 184, 166, 0.16)',
          border: '1px solid rgba(45, 212, 191, 0.42)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: COLORS.mintSoft,
          flexShrink: 0,
        }}
      >
        <KeySvg />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div style={{ fontFamily: FONT_MONO, fontSize: 11.5, color: COLORS.textSecondary }}>
          uselyga.com/drop/pvc…
          <span
            style={{
              padding: '1px 5px',
              marginLeft: 2,
              borderRadius: 5,
              backgroundColor: 'rgba(45, 212, 191, 0.18)',
              color: COLORS.mintSoft,
              fontWeight: 700,
            }}
          >
            #key=…
          </span>
        </div>
        <span style={{ fontSize: 11, color: COLORS.textSecondary }}>
          Decryption key stays in the URL · No account needed
        </span>
      </div>
    </PayoffShell>
  );
};

export interface StepBeat {
  step: string;
  text: string;
  active: boolean;
}

export const StepCaptionBar: React.FC<{
  step: string;
  text: string;
  totalSteps: number;
  currentStepIndex: number;
}> = ({ step, text, totalSteps, currentStepIndex }) => {
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 14,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
        zIndex: 60,
      }}
    >
      <div
        style={{
          padding: '8px 16px',
          borderRadius: 999,
          backgroundColor: 'rgba(8, 14, 13, 0.92)',
          border: '1px solid rgba(94, 234, 212, 0.34)',
          boxShadow: '0 12px 32px rgba(0, 0, 0, 0.50)',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <span
          style={{
            fontFamily: FONT_MONO,
            fontSize: 11,
            fontWeight: 700,
            color: '#042220',
            backgroundColor: COLORS.mintSoft,
            padding: '2px 7px',
            borderRadius: 999,
          }}
        >
          {step}
        </span>
        <span
          style={{
            fontFamily: FONT_SANS,
            fontSize: 13.5,
            fontWeight: 600,
            color: '#f8fafc',
          }}
        >
          {text}
        </span>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 2 }}>
          {Array.from({ length: totalSteps }).map((_, i) => (
            <span
              key={i}
              style={{
                width: i === currentStepIndex ? 14 : 5,
                height: 5,
                borderRadius: 999,
                backgroundColor:
                  i === currentStepIndex ? COLORS.mintSoft : 'rgba(255, 255, 255, 0.22)',
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

function CheckSvg() {
  return (
    <svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
      <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function FolderSvg() {
  return (
    <svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </svg>
  );
}

function KeySvg() {
  return (
    <svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="M21 2l-9.6 9.6M15.5 7.5l3 3" strokeLinecap="round" />
    </svg>
  );
}
