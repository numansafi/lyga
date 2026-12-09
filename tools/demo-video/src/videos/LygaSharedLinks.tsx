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

export const SHARED_TOTAL_FRAMES = 240; // 8s @ 30fps

export const LygaSharedLinks: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const F_OPEN_SHARE = 44;
  const F_CREATE_LINK = 104;
  const F_COPY_LINK = 166;

  const camModal = studioCameraPoint(960, 560, 1.24);
  const camUrl = studioCameraPoint(960, 620, 1.45);

  const camScale = interpolate(
    frame,
    [0, 26, F_OPEN_SHARE + 12, F_CREATE_LINK + 8, F_CREATE_LINK + 24, F_COPY_LINK + 18, SHARED_TOTAL_FRAMES - 14, SHARED_TOTAL_FRAMES],
    [1.0, 1.0, camModal.scale, camModal.scale, camUrl.scale, camUrl.scale, 1.03, 1.0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic) }
  );
  const camX = interpolate(
    frame,
    [0, 26, F_OPEN_SHARE + 12, F_CREATE_LINK + 8, F_CREATE_LINK + 24, F_COPY_LINK + 18, SHARED_TOTAL_FRAMES - 14, SHARED_TOTAL_FRAMES],
    [0, 0, camModal.x, camModal.x, camUrl.x, camUrl.x, 0, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic) }
  );
  const camY = interpolate(
    frame,
    [0, 26, F_OPEN_SHARE + 12, F_CREATE_LINK + 8, F_CREATE_LINK + 24, F_COPY_LINK + 18, SHARED_TOTAL_FRAMES - 14, SHARED_TOTAL_FRAMES],
    [0, 0, camModal.y, camModal.y, camUrl.y, camUrl.y, 0, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic) }
  );

  const modalOpen = frame >= F_OPEN_SHARE;
  const modalSpring = spring({
    frame: Math.max(0, frame - F_OPEN_SHARE),
    fps,
    config: { damping: 16, stiffness: 220 },
  });

  const linkCreated = frame >= F_CREATE_LINK;
  const linkCopied = frame >= F_COPY_LINK;

  return (
    <FeatureStudioStage camScale={camScale} camX={camX} camY={camY}>
      <MineralCard left={340} top={150} width={1240} height={780}>
        {/* Header */}
        <div
          style={{
            height: 76,
            padding: '0 32px',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
            backgroundColor: '#0e1615',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span style={{ fontSize: 24, fontWeight: 700, color: '#f8fafc' }}>
            Drop Links
          </span>
          <MonoTag>Zero-knowledge #key=</MonoTag>
        </div>

        <div style={{ padding: '40px 48px', position: 'relative' }}>
          {/* File Row */}
          <div
            style={{
              borderRadius: 18,
              backgroundColor: '#121d1b',
              border: '1px solid rgba(255,255,255,0.12)',
              padding: '24px 28px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
              <div
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: 16,
                  backgroundColor: 'rgba(20, 184, 166, 0.16)',
                  border: '1px solid rgba(45, 212, 191, 0.36)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontFamily: FONT_MONO,
                  fontSize: 18,
                  fontWeight: 700,
                  color: '#5eead4',
                }}
              >
                PDF
              </div>
              <div>
                <div style={{ fontSize: 26, fontWeight: 700, color: '#f8fafc' }}>
                  Brand_Deck_v4.pdf
                </div>
                <div style={{ fontFamily: FONT_MONO, fontSize: 17, color: '#94a3b8' }}>
                  18.4 MB · Encrypted in vault
                </div>
              </div>
            </div>

            <div
              style={{
                padding: '13px 24px',
                borderRadius: 12,
                backgroundColor: COLORS.mintPrimary,
                color: '#042f2e',
                fontSize: 19,
                fontWeight: 700,
              }}
            >
              Share link
            </div>
          </div>

          {/* Share / Drop Link Modal */}
          {modalOpen && (
            <div
              style={{
                marginTop: 28,
                borderRadius: 20,
                backgroundColor: '#111b19',
                border: '1.5px solid rgba(94, 234, 212, 0.34)',
                boxShadow: '0 28px 64px rgba(0, 0, 0, 0.55)',
                padding: '30px 32px',
                display: 'flex',
                flexDirection: 'column',
                gap: 22,
                opacity: interpolate(modalSpring, [0, 1], [0, 1]),
                transform: `translateY(${interpolate(modalSpring, [0, 1], [18, 0])}px)`,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ fontSize: 25, fontWeight: 700, color: '#f8fafc' }}>
                  Create encrypted Drop Link
                </div>
                <MonoTag>No account needed to open</MonoTag>
              </div>

              {!linkCreated ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
                  <div style={{ display: 'flex', gap: 12 }}>
                    <MonoTag>Expires in 7 days</MonoTag>
                    <MonoTag tone="slate">Download enabled</MonoTag>
                  </div>
                  <div
                    style={{
                      padding: '14px 26px',
                      borderRadius: 12,
                      backgroundColor: COLORS.mintPrimary,
                      color: '#042f2e',
                      fontSize: 19,
                      fontWeight: 700,
                    }}
                  >
                    Create Drop Link
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <div
                    style={{
                      padding: '18px 22px',
                      borderRadius: 14,
                      backgroundColor: '#09100f',
                      border: '1px solid rgba(94, 234, 212, 0.40)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 16,
                    }}
                  >
                    <div style={{ fontFamily: FONT_MONO, fontSize: 20, color: '#cbd5e1', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                      <span>https://uselyga.com/drop/9xK2mP</span>
                      <span style={{ color: '#2dd4bf', fontWeight: 700 }}>#key=7mQ9vR4zL2</span>
                    </div>

                    <div
                      style={{
                        padding: '12px 22px',
                        borderRadius: 10,
                        backgroundColor: linkCopied ? 'rgba(20, 184, 166, 0.22)' : COLORS.mintPrimary,
                        border: linkCopied ? '1px solid rgba(94, 234, 212, 0.6)' : 'none',
                        color: linkCopied ? '#5eead4' : '#042f2e',
                        fontSize: 18,
                        fontWeight: 700,
                        flexShrink: 0,
                      }}
                    >
                      {linkCopied ? '✓ Copied' : 'Copy link'}
                    </div>
                  </div>

                  <div style={{ fontFamily: FONT_MONO, fontSize: 15.5, color: '#99f6e4' }}>
                    Key stays in #fragment — never sent to Lyga servers
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </MineralCard>

      <StudioCursor
        frame={frame}
        waypoints={[
          { frame: 0, x: 980, y: 540 },
          { frame: 38, x: 1455, y: 325 },
          { frame: 60, x: 1455, y: 325 },
          { frame: 96, x: 1410, y: 530 },
          { frame: 120, x: 1410, y: 530 },
          { frame: 158, x: 1438, y: 525 },
        ]}
        clickFrames={[F_OPEN_SHARE, F_CREATE_LINK, F_COPY_LINK]}
      />
    </FeatureStudioStage>
  );
};
