import React from 'react';
import { AbsoluteFill, Easing, interpolate, spring, useVideoConfig } from 'remotion';
import { CameraFrame, COLORS, FONT_MONO, FONT_SANS } from './LygaStage';

export interface FeatureStudioStageProps {
  camScale?: number;
  camX?: number;
  camY?: number;
  children: React.ReactNode;
}

/**
 * Clean Daylight Studio backdrop + subtle ambient glow for 1920x1080 feature videos.
 * Designed to sit seamlessly inside FeatureVideosSection.tsx without double-box clutter.
 */
export const FeatureStudioStage: React.FC<FeatureStudioStageProps> = ({
  camScale = 1,
  camX = 0,
  camY = 0,
  children,
}) => {
  return (
    <AbsoluteFill
      style={{
        backgroundColor: '#ebf2f0',
        backgroundImage: [
          'radial-gradient(ellipse 70% 60% at 24% 24%, rgba(20, 184, 166, 0.14), transparent 68%)',
          'radial-gradient(ellipse 65% 58% at 78% 76%, rgba(17, 94, 89, 0.12), transparent 68%)',
          'linear-gradient(155deg, #f5f9f8 0%, #e6efed 100%)',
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

      {/* Subtle architectural grid */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage:
            'radial-gradient(rgba(17, 94, 89, 0.14) 1.2px, transparent 1.2px)',
          backgroundSize: '32px 32px',
          opacity: 0.45,
          pointerEvents: 'none',
        }}
      />

      <CameraFrame scale={camScale} x={camX} y={camY}>
        {children}
      </CameraFrame>
    </AbsoluteFill>
  );
};

export interface StudioCursorProps {
  frame: number;
  waypoints: Array<{ frame: number; x: number; y: number }>;
  clickFrames?: number[];
}

export const StudioCursor: React.FC<StudioCursorProps> = ({
  frame,
  waypoints,
  clickFrames = [],
}) => {
  const { fps } = useVideoConfig();

  let x = waypoints[0]?.x ?? 960;
  let y = waypoints[0]?.y ?? 540;

  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    if (frame >= a.frame && frame <= b.frame) {
      x = interpolate(frame, [a.frame, b.frame], [a.x, b.x], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
        easing: Easing.inOut(Easing.cubic),
      });
      y = interpolate(frame, [a.frame, b.frame], [a.y, b.y], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
        easing: Easing.inOut(Easing.cubic),
      });
      break;
    } else if (frame > b.frame) {
      x = b.x;
      y = b.y;
    }
  }

  let clickScale = 1;
  let rippleRadius = 0;
  let rippleAlpha = 0;

  for (const cf of clickFrames) {
    const dt = frame - cf;
    if (dt >= 0 && dt <= 20) {
      const s = spring({ frame: dt, fps, config: { damping: 14, stiffness: 280 } });
      clickScale = dt < 6 ? interpolate(dt, [0, 5], [1, 0.84]) : interpolate(s, [0, 1], [0.84, 1]);
      rippleRadius = interpolate(dt, [0, 18], [8, 44], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
        easing: Easing.out(Easing.cubic),
      });
      rippleAlpha = interpolate(dt, [0, 4, 18], [0, 0.78, 0], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });
      break;
    }
  }

  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        pointerEvents: 'none',
        zIndex: 80,
      }}
    >
      {rippleAlpha > 0.01 && (
        <div
          style={{
            position: 'absolute',
            left: -rippleRadius,
            top: -rippleRadius,
            width: rippleRadius * 2,
            height: rippleRadius * 2,
            borderRadius: '50%',
            border: '2.5px solid #2dd4bf',
            opacity: rippleAlpha,
          }}
        />
      )}
      <svg
        width={38}
        height={38}
        viewBox="0 0 24 24"
        style={{
          transform: `scale(${clickScale})`,
          transformOrigin: '3px 3px',
          filter: 'drop-shadow(0 8px 16px rgba(0, 0, 0, 0.42))',
        }}
      >
        <path
          d="M4 2.5L20 11.5L12.5 13.5L9.5 21L4 2.5Z"
          fill="#ffffff"
          stroke="#0a0f0e"
          strokeWidth={1.7}
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
};

export function studioCameraPoint(targetX: number, targetY: number, scale: number) {
  const maxTx = Math.max(0, 960 * (scale - 1));
  const maxTy = Math.max(0, 540 * (scale - 1));
  const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  return {
    scale,
    x: clamp(-(targetX - 960) * scale, maxTx),
    y: clamp(-(targetY - 540) * scale, maxTy),
  };
}

export const MineralCard: React.FC<{
  left: number;
  top: number;
  width: number;
  height?: number;
  children: React.ReactNode;
  style?: React.CSSProperties;
}> = ({ left, top, width, height, children, style }) => (
  <div
    style={{
      position: 'absolute',
      left,
      top,
      width,
      height,
      borderRadius: 24,
      backgroundColor: '#0b1211',
      border: '1px solid rgba(255, 255, 255, 0.14)',
      boxShadow:
        '0 36px 90px rgba(7, 38, 35, 0.28), 0 10px 28px rgba(7, 38, 35, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.08)',
      overflow: 'hidden',
      ...style,
    }}
  >
    {children}
  </div>
);

export const MonoTag: React.FC<{
  children: React.ReactNode;
  tone?: 'mint' | 'slate';
}> = ({ children, tone = 'mint' }) => (
  <span
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 6,
      padding: '5px 12px',
      borderRadius: 999,
      fontFamily: FONT_MONO,
      fontSize: 15,
      fontWeight: 600,
      backgroundColor: tone === 'mint' ? 'rgba(20, 184, 166, 0.16)' : 'rgba(255, 255, 255, 0.08)',
      border:
        tone === 'mint'
          ? '1px solid rgba(45, 212, 191, 0.40)'
          : '1px solid rgba(255, 255, 255, 0.14)',
      color: tone === 'mint' ? '#5eead4' : '#cbd5e1',
    }}
  >
    {children}
  </span>
);
