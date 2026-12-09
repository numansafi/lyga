import React from 'react';
import {
  AbsoluteFill,
  Easing,
  OffthreadVideo,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';

const BEATS = [
  {
    start: 0,
    end: 135,
    step: '01',
    title: 'Scan QR — no desktop install',
    sub: 'Approve from your phone to unlock your browser',
  },
  {
    start: 135,
    end: 285,
    step: '02',
    title: 'Drop full-size files & notes',
    sub: 'Encrypted with AES-256-GCM before upload',
  },
  {
    start: 285,
    end: 420,
    step: '03',
    title: 'Arrives untouched in your browser',
    sub: 'Original quality · #wmk= key stays on your device',
  },
];

export const LygaDemo: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Spring entrance for devices
  const phoneEnter = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 120 },
  });
  const desktopEnter = spring({
    frame: Math.max(0, frame - 6),
    fps,
    config: { damping: 16, stiffness: 110 },
  });

  // Smooth Screen-Studio-style camera zoom & pan across the 3 beats
  const cameraScale = interpolate(
    frame,
    [0, 25, 115, 155, 255, 295, 365, 420],
    [1.0, 1.07, 1.07, 1.16, 1.16, 1.1, 1.02, 1.0],
    {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
      easing: Easing.inOut(Easing.cubic),
    }
  );

  const cameraX = interpolate(
    frame,
    [0, 25, 115, 155, 255, 295, 365, 420],
    [0, -24, -24, 115, 115, -55, 0, 0],
    {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
      easing: Easing.inOut(Easing.cubic),
    }
  );

  const cameraY = interpolate(
    frame,
    [0, 25, 115, 155, 255, 295, 365, 420],
    [0, 12, 12, 18, 18, 8, 0, 0],
    {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
      easing: Easing.inOut(Easing.cubic),
    }
  );

  // Active beat callout
  const activeBeatIndex = BEATS.findIndex((b) => frame >= b.start && frame < b.end);
  const beat = BEATS[activeBeatIndex === -1 ? BEATS.length - 1 : activeBeatIndex];
  const beatLocalFrame = frame - beat.start;
  const pillOpacity = interpolate(beatLocalFrame, [0, 12], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const pillY = interpolate(beatLocalFrame, [0, 14], [10, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  // Animated encrypted pulse along the Phone -> Desktop bridge
  const pulseProgress = (frame % 45) / 45;
  const pulseX = interpolate(pulseProgress, [0, 1], [0, 40]);
  const pulseOpacity = interpolate(pulseProgress, [0, 0.2, 0.8, 1], [0, 1, 1, 0]);

  return (
    <AbsoluteFill
      style={{
        background:
          'radial-gradient(ellipse 75% 50% at 50% 100%, rgba(45, 212, 191, 0.16), transparent 70%), linear-gradient(180deg, #06221f 0%, #0a1413 55%, #07100f 100%)',
        fontFamily: "'Bricolage Grotesque', system-ui, sans-serif",
        color: '#f3f7f6',
        overflow: 'hidden',
      }}
    >
      {/* Top Floating Callout Pill */}
      <div
        style={{
          position: 'absolute',
          top: 26,
          left: 0,
          right: 0,
          zIndex: 20,
          display: 'flex',
          justifyContent: 'center',
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 12,
            padding: '9px 18px',
            borderRadius: 999,
            background: 'rgba(10, 15, 14, 0.86)',
            border: '1px solid rgba(45, 212, 191, 0.34)',
            boxShadow: '0 12px 32px rgba(0, 0, 0, 0.42)',
            opacity: pillOpacity,
            transform: `translateY(${pillY}px)`,
          }}
        >
          <span
            style={{
              padding: '3px 8px',
              borderRadius: 999,
              background: '#5eead4',
              color: '#042220',
              fontSize: 12,
              fontWeight: 800,
              letterSpacing: '0.02em',
            }}
          >
            {beat.step}
          </span>
          <span style={{ fontSize: 15, fontWeight: 700, color: '#ffffff' }}>{beat.title}</span>
          <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.68)' }}>· {beat.sub}</span>
        </div>
      </div>

      {/* Camera-Controlled Dual-Device Stage */}
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          paddingTop: 44,
          transform: `translate3d(${cameraX}px, ${cameraY}px, 0) scale(${cameraScale})`,
          transformOrigin: 'center center',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 0,
          }}
        >
          {/* Left: iPhone Frame */}
          <div
            style={{
              width: 294,
              height: 528,
              borderRadius: 34,
              padding: 10,
              background: '#070b0a',
              border: '2px solid rgba(255, 255, 255, 0.22)',
              boxShadow:
                '0 28px 64px rgba(0, 0, 0, 0.58), inset 0 0 0 1px rgba(255, 255, 255, 0.06)',
              transform: `translateY(${interpolate(phoneEnter, [0, 1], [36, 0])}px)`,
              opacity: phoneEnter,
              flexShrink: 0,
            }}
          >
            <div
              style={{
                width: '100%',
                height: '100%',
                borderRadius: 24,
                overflow: 'hidden',
                background: '#0a0f0e',
                border: '1px solid rgba(255,255,255,0.08)',
              }}
            >
              <OffthreadVideo
                src={staticFile('lyga-phone.webm')}
                startFrom={58}
                playbackRate={1.25}
                muted
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                }}
              />
            </div>
          </div>

          {/* Center: Sync Bridge */}
          <div
            style={{
              width: 48,
              height: 2,
              background:
                'linear-gradient(90deg, rgba(45,212,191,0.22), #2dd4bf, rgba(45,212,191,0.22))',
              position: 'relative',
              flexShrink: 0,
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: -4,
                left: pulseX,
                width: 10,
                height: 10,
                borderRadius: 999,
                background: '#5eead4',
                boxShadow: '0 0 14px #5eead4',
                opacity: pulseOpacity,
              }}
            />
          </div>

          {/* Right: Desktop Browser Frame */}
          <div
            style={{
              width: 846,
              height: 528,
              borderRadius: 18,
              background: '#0a0f0e',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              boxShadow: '0 28px 72px rgba(0, 0, 0, 0.58)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              transform: `translateY(${interpolate(desktopEnter, [0, 1], [36, 0])}px)`,
              opacity: desktopEnter,
              flexShrink: 0,
            }}
          >
            {/* Browser Chrome */}
            <div
              style={{
                height: 36,
                padding: '0 14px',
                background: '#0d1312',
                borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexShrink: 0,
              }}
            >
              <div style={{ display: 'flex', gap: 6 }}>
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 999,
                    background: 'rgba(255,255,255,0.18)',
                  }}
                />
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 999,
                    background: 'rgba(255,255,255,0.18)',
                  }}
                />
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 999,
                    background: 'rgba(255,255,255,0.18)',
                  }}
                />
              </div>

              <div
                style={{
                  padding: '4px 12px',
                  borderRadius: 7,
                  background: 'rgba(255,255,255,0.05)',
                  border: '1px solid rgba(255,255,255,0.08)',
                  fontFamily: "'JetBrains Mono', ui-monospace, monospace",
                  fontSize: 12,
                  color: 'rgba(255,255,255,0.78)',
                }}
              >
                uselyga.com/app#wmk=•••
              </div>

              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: '#2dd4bf',
                }}
              >
                Encrypted on device
              </div>
            </div>

            {/* Desktop Video Screen */}
            <div style={{ flex: 1, background: '#0a0f0e', overflow: 'hidden' }}>
              <OffthreadVideo
                src={staticFile('lyga-desktop.webm')}
                playbackRate={1.25}
                muted
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Progress Timeline Bar */}
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: 4,
          background: 'rgba(255,255,255,0.08)',
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${(frame / 420) * 100}%`,
            background: 'linear-gradient(90deg, #14b8a6, #5eead4)',
          }}
        />
      </div>
    </AbsoluteFill>
  );
};
