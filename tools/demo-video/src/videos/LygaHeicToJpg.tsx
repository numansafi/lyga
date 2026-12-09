import React from 'react';
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  FeatureStudioStage,
  MineralCard,
  MonoTag,
  StudioCursor,
  studioCameraPoint,
} from '../shared/FeatureStudioStage';
import { COLORS, FONT_MONO } from '../shared/LygaStage';

export const HEIC_TOTAL_FRAMES = 210; // 7s @ 30fps

export const LygaHeicToJpg: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Choreography keyframes
  const F_OPEN_MENU = 48;
  const F_CLICK_JPG = 112;
  const F_DONE = 148;

  // Screen-Studio macro camera focus
  const camMenu = studioCameraPoint(1160, 560, 1.38);
  const camToast = studioCameraPoint(1100, 590, 1.24);

  const camScale = interpolate(
    frame,
    [0, 32, F_OPEN_MENU + 8, F_CLICK_JPG + 10, F_DONE + 16, HEIC_TOTAL_FRAMES - 14, HEIC_TOTAL_FRAMES],
    [1.0, 1.0, camMenu.scale, camMenu.scale, camToast.scale, 1.04, 1.0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic) }
  );
  const camX = interpolate(
    frame,
    [0, 32, F_OPEN_MENU + 8, F_CLICK_JPG + 10, F_DONE + 16, HEIC_TOTAL_FRAMES - 14, HEIC_TOTAL_FRAMES],
    [0, 0, camMenu.x, camMenu.x, camToast.x, 0, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic) }
  );
  const camY = interpolate(
    frame,
    [0, 32, F_OPEN_MENU + 8, F_CLICK_JPG + 10, F_DONE + 16, HEIC_TOTAL_FRAMES - 14, HEIC_TOTAL_FRAMES],
    [0, 0, camMenu.y, camMenu.y, camToast.y, 0, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic) }
  );

  const menuSpring = spring({
    frame: Math.max(0, frame - F_OPEN_MENU),
    fps,
    config: { damping: 16, stiffness: 240 },
  });
  const menuVisible = frame >= F_OPEN_MENU && frame < F_CLICK_JPG + 10;
  const menuOpacity = menuVisible
    ? interpolate(frame, [F_OPEN_MENU, F_OPEN_MENU + 8, F_CLICK_JPG + 4, F_CLICK_JPG + 10], [0, 1, 1, 0], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      })
    : 0;

  const isHoverMenuBtn = frame >= 36 && frame < F_OPEN_MENU + 6;
  const isHoverJpgItem = frame >= 86 && frame <= F_CLICK_JPG + 8;

  const convertProgress = interpolate(frame, [F_CLICK_JPG + 4, F_DONE], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const isConverting = frame >= F_CLICK_JPG + 4 && frame < F_DONE;
  const isConverted = frame >= F_DONE;

  const toastSpring = spring({
    frame: Math.max(0, frame - F_DONE),
    fps,
    config: { damping: 15, stiffness: 220 },
  });

  // Loop veil for smooth restart
  const introFade = interpolate(frame, [0, 8], [0.22, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <FeatureStudioStage camScale={camScale} camX={camX} camY={camY}>
      {/* Main centered Lyga Photo Card */}
      <MineralCard left={340} top={165} width={1240} height={740}>
        {/* Minimal workspace header */}
        <div
          style={{
            height: 76,
            padding: '0 32px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            backgroundColor: '#0e1615',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <svg width={32} height={32} viewBox="48 48 160 178" fill="none">
              <path
                d="M64 94L92 66v116h100l-28 28"
                stroke={COLORS.mintBright}
                strokeWidth={18}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span style={{ fontSize: 25, fontWeight: 700, color: '#f8fafc', letterSpacing: '-0.02em' }}>
              My Lyga
            </span>
            <MonoTag>100% local</MonoTag>
          </div>
          <span style={{ fontFamily: FONT_MONO, fontSize: 16, color: '#94a3b8' }}>
            My Phone → This browser
          </span>
        </div>

        {/* Focused Feed Message Row */}
        <div style={{ padding: '44px 48px', position: 'relative' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 16,
            }}
          >
            <span style={{ fontSize: 18, fontWeight: 600, color: '#94a3b8' }}>
              My Phone · Just now
            </span>
            <MonoTag tone={isConverted ? 'mint' : 'slate'}>
              {isConverted ? 'HEIC → JPG' : 'Original HEIC'}
            </MonoTag>
          </div>

          {/* Photo Bubble */}
          <div
            style={{
              borderRadius: 20,
              backgroundColor: '#121d1b',
              border: '1px solid rgba(255, 255, 255, 0.10)',
              padding: 24,
              display: 'flex',
              alignItems: 'center',
              gap: 32,
              position: 'relative',
            }}
          >
            {/* Studio Photo Thumbnail */}
            <div
              style={{
                width: 360,
                height: 270,
                borderRadius: 14,
                overflow: 'hidden',
                position: 'relative',
                flexShrink: 0,
                background:
                  'linear-gradient(135deg, #134e4a 0%, #0f766e 38%, #f59e0b 82%, #fde68a 100%)',
                boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.12)',
              }}
            >
              {/* Stylized mountain/sun vector illustration */}
              <svg width="360" height="270" viewBox="0 0 360 270" fill="none">
                <circle cx="274" cy="74" r="34" fill="#fef3c7" opacity="0.92" />
                <path d="M0 218 L98 118 L184 186 L252 132 L360 222 L360 270 L0 270 Z" fill="#062825" opacity="0.88" />
                <path d="M0 242 L130 164 L224 224 L305 178 L360 236 L360 270 L0 270 Z" fill="#041917" />
              </svg>
              <div
                style={{
                  position: 'absolute',
                  left: 14,
                  bottom: 14,
                  padding: '6px 12px',
                  borderRadius: 8,
                  backgroundColor: 'rgba(6, 12, 11, 0.78)',
                  border: '1px solid rgba(255,255,255,0.14)',
                  fontFamily: FONT_MONO,
                  fontSize: 14,
                  fontWeight: 600,
                  color: '#f8fafc',
                }}
              >
                {isConverted ? 'IMG_4821.jpg' : 'IMG_4821.HEIC'}
              </div>
            </div>

            {/* Metadata + Action */}
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div
                style={{
                  fontSize: 32,
                  fontWeight: 700,
                  color: '#f8fafc',
                  letterSpacing: '-0.02em',
                }}
              >
                {isConverted ? 'IMG_4821.jpg' : 'IMG_4821.HEIC'}
              </div>
              <div style={{ fontFamily: FONT_MONO, fontSize: 19, color: '#94a3b8' }}>
                4.8 MB · 4032 × 3024 · iPhone 16 Pro
              </div>

              {isConverting && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 6 }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontFamily: FONT_MONO,
                      fontSize: 16,
                      color: '#5eead4',
                    }}
                  >
                    <span>Converting with WebAssembly in browser...</span>
                    <span>{Math.round(convertProgress * 100)}%</span>
                  </div>
                  <div
                    style={{
                      height: 10,
                      borderRadius: 999,
                      backgroundColor: 'rgba(255,255,255,0.08)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${convertProgress * 100}%`,
                        height: '100%',
                        borderRadius: 999,
                        background: 'linear-gradient(90deg, #14b8a6, #5eead4)',
                      }}
                    />
                  </div>
                </div>
              )}

              {isConverted && (
                <div
                  style={{
                    marginTop: 6,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '10px 18px',
                    borderRadius: 12,
                    backgroundColor: 'rgba(20, 184, 166, 0.14)',
                    border: '1px solid rgba(45, 212, 191, 0.36)',
                    fontSize: 18,
                    fontWeight: 600,
                    color: '#99f6e4',
                    width: 'fit-content',
                  }}
                >
                  <span>✓ Saved locally · Zero server upload</span>
                </div>
              )}
            </div>

            {/* ⋯ More actions button */}
            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: 14,
                backgroundColor: isHoverMenuBtn ? 'rgba(20, 184, 166, 0.22)' : 'rgba(255, 255, 255, 0.06)',
                border: isHoverMenuBtn
                  ? '1.5px solid rgba(94, 234, 212, 0.72)'
                  : '1px solid rgba(255, 255, 255, 0.12)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 28,
                fontWeight: 700,
                color: '#f8fafc',
                flexShrink: 0,
                alignSelf: 'flex-start',
              }}
            >
              ⋯
            </div>
          </div>

          {/* Crisp Dropdown Menu */}
          {menuOpacity > 0.01 && (
            <div
              style={{
                position: 'absolute',
                right: 72,
                top: 162,
                width: 310,
                borderRadius: 18,
                backgroundColor: '#131f1d',
                border: '1px solid rgba(94, 234, 212, 0.28)',
                boxShadow: '0 28px 64px rgba(0, 0, 0, 0.65)',
                padding: 10,
                opacity: menuOpacity,
                transform: `scale(${interpolate(menuSpring, [0, 1], [0.92, 1])}) translateY(${interpolate(menuSpring, [0, 1], [-8, 0])}px)`,
                transformOrigin: 'top right',
                zIndex: 30,
              }}
            >
              {[
                { label: 'Preview original', active: false },
                { label: 'Save as .JPG', badge: 'Local', active: true },
                { label: 'Create Drop Link', active: false },
                { label: 'Download .HEIC', active: false },
              ].map((item) => (
                <div
                  key={item.label}
                  style={{
                    padding: '15px 18px',
                    borderRadius: 12,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    backgroundColor:
                      item.active && isHoverJpgItem ? 'rgba(20, 184, 166, 0.24)' : 'transparent',
                    border:
                      item.active && isHoverJpgItem
                        ? '1px solid rgba(94, 234, 212, 0.55)'
                        : '1px solid transparent',
                    color: item.active ? '#f8fafc' : '#cbd5e1',
                    fontSize: 20,
                    fontWeight: item.active ? 700 : 500,
                  }}
                >
                  <span>{item.label}</span>
                  {item.badge && <MonoTag>{item.badge}</MonoTag>}
                </div>
              ))}
            </div>
          )}

          {/* Downloads Confirmation Toast */}
          {isConverted && (
            <div
              style={{
                marginTop: 28,
                padding: '20px 26px',
                borderRadius: 16,
                backgroundColor: '#0f1b19',
                border: '1px solid rgba(94, 234, 212, 0.34)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                opacity: interpolate(toastSpring, [0, 1], [0, 1]),
                transform: `translateY(${interpolate(toastSpring, [0, 1], [16, 0])}px)`,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 12,
                    backgroundColor: 'rgba(20, 184, 166, 0.20)',
                    color: '#5eead4',
                    fontSize: 22,
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  ↓
                </div>
                <div>
                  <div style={{ fontSize: 21, fontWeight: 700, color: '#f8fafc' }}>
                    IMG_4821.jpg saved to Downloads
                  </div>
                  <div style={{ fontFamily: FONT_MONO, fontSize: 15, color: '#94a3b8' }}>
                    Converted locally via WebAssembly · No cloud converter needed
                  </div>
                </div>
              </div>
              <MonoTag>Ready</MonoTag>
            </div>
          )}
        </div>
      </MineralCard>

      <StudioCursor
        frame={frame}
        waypoints={[
          { frame: 0, x: 1080, y: 660 },
          { frame: 38, x: 1480, y: 318 },
          { frame: 64, x: 1480, y: 318 },
          { frame: 96, x: 1320, y: 465 },
          { frame: 150, x: 1320, y: 465 },
        ]}
        clickFrames={[F_OPEN_MENU, F_CLICK_JPG]}
      />

      {introFade > 0.01 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            backgroundColor: `rgba(240, 246, 245, ${introFade})`,
            pointerEvents: 'none',
            zIndex: 90,
          }}
        />
      )}
    </FeatureStudioStage>
  );
};
