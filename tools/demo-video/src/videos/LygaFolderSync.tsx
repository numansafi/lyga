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

export const FOLDER_TOTAL_FRAMES = 240; // 8s @ 30fps

export const LygaFolderSync: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const F_LINK_CLICK = 46;
  const F_LINKED = 66;
  const F_DROP_START = 96;
  const F_SAVED = 152;

  const camToggle = studioCameraPoint(1320, 400, 1.32);
  const camTransfer = studioCameraPoint(960, 540, 1.06);
  const camFolderRow = studioCameraPoint(1320, 680, 1.36);

  const camScale = interpolate(
    frame,
    [0, 24, F_LINK_CLICK + 8, F_LINKED + 14, F_DROP_START + 10, F_SAVED - 4, F_SAVED + 14, FOLDER_TOTAL_FRAMES - 14, FOLDER_TOTAL_FRAMES],
    [1.0, camToggle.scale, camToggle.scale, camTransfer.scale, camTransfer.scale, camFolderRow.scale, camFolderRow.scale, 1.03, 1.0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic) }
  );
  const camX = interpolate(
    frame,
    [0, 24, F_LINK_CLICK + 8, F_LINKED + 14, F_DROP_START + 10, F_SAVED - 4, F_SAVED + 14, FOLDER_TOTAL_FRAMES - 14, FOLDER_TOTAL_FRAMES],
    [0, camToggle.x, camToggle.x, camTransfer.x, camTransfer.x, camFolderRow.x, camFolderRow.x, 0, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic) }
  );
  const camY = interpolate(
    frame,
    [0, 24, F_LINK_CLICK + 8, F_LINKED + 14, F_DROP_START + 10, F_SAVED - 4, F_SAVED + 14, FOLDER_TOTAL_FRAMES - 14, FOLDER_TOTAL_FRAMES],
    [0, camToggle.y, camToggle.y, camTransfer.y, camTransfer.y, camFolderRow.y, camFolderRow.y, 0, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic) }
  );

  const isLinked = frame >= F_LINKED;
  const beamProgress = interpolate(frame, [F_DROP_START, F_SAVED], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const isBeaming = frame >= F_DROP_START && frame < F_SAVED;
  const isSaved = frame >= F_SAVED;

  const savedSpring = spring({
    frame: Math.max(0, frame - F_SAVED),
    fps,
    config: { damping: 15, stiffness: 210 },
  });

  return (
    <FeatureStudioStage camScale={camScale} camX={camX} camY={camY}>
      {/* Left Card: Phone dropping 4K clip */}
      <MineralCard left={160} top={180} width={520} height={720} style={{ borderRadius: 38 }}>
        <div
          style={{
            height: 68,
            padding: '0 26px',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span style={{ fontSize: 22, fontWeight: 700, color: '#f8fafc' }}>My Phone</span>
          <MonoTag>Paired</MonoTag>
        </div>

        <div style={{ padding: 28, display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ fontSize: 17, color: '#94a3b8' }}>Drop to workspace</div>

          <div
            style={{
              borderRadius: 18,
              backgroundColor: '#13201e',
              border:
                isBeaming || isSaved
                  ? '1.5px solid rgba(94, 234, 212, 0.55)'
                  : '1px solid rgba(255,255,255,0.12)',
              padding: 22,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div
              style={{
                height: 220,
                borderRadius: 12,
                background: 'linear-gradient(140deg, #0d9488 0%, #115e59 55%, #042f2e 100%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                position: 'relative',
              }}
            >
              <div
                style={{
                  width: 68,
                  height: 68,
                  borderRadius: '50%',
                  backgroundColor: 'rgba(6, 12, 11, 0.72)',
                  border: '1.5px solid rgba(94, 234, 212, 0.65)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#f8fafc',
                  fontSize: 24,
                }}
              >
                ▶
              </div>
              <div
                style={{
                  position: 'absolute',
                  left: 14,
                  top: 14,
                  padding: '4px 10px',
                  borderRadius: 8,
                  backgroundColor: 'rgba(6, 12, 11, 0.78)',
                  fontFamily: FONT_MONO,
                  fontSize: 13,
                  color: '#5eead4',
                }}
              >
                4K · 60fps
              </div>
            </div>

            <div style={{ fontSize: 24, fontWeight: 700, color: '#f8fafc' }}>
              4K_Clip_09.MOV
            </div>
            <div style={{ fontFamily: FONT_MONO, fontSize: 16, color: '#94a3b8' }}>
              284 MB · Original ProRes
            </div>
            <MonoTag tone={isSaved ? 'mint' : 'slate'}>
              {isSaved ? '✓ Sent & auto-saved' : isBeaming ? 'Encrypting & streaming...' : 'Ready to send'}
            </MonoTag>
          </div>
        </div>
      </MineralCard>

      {/* Center Animated Encrypted Pulse */}
      <div
        style={{
          position: 'absolute',
          left: 696,
          top: 520,
          width: 148,
          height: 40,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            width: '100%',
            height: 3,
            background: isBeaming
              ? 'linear-gradient(90deg, rgba(20,184,166,0.3), #5eead4, rgba(20,184,166,0.3))'
              : 'rgba(17, 94, 89, 0.24)',
          }}
        />
        {isBeaming && (
          <div
            style={{
              position: 'absolute',
              left: beamProgress * 124,
              width: 18,
              height: 18,
              borderRadius: '50%',
              backgroundColor: '#5eead4',
              boxShadow: '0 0 22px #14b8a6',
            }}
          />
        )}
      </div>

      {/* Right Card: Auto-save to PC Folder */}
      <MineralCard left={860} top={160} width={900} height={760}>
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
            Auto-save to PC
          </span>
          <MonoTag tone={isLinked ? 'mint' : 'slate'}>
            {isLinked ? '● Folder linked' : 'Not linked'}
          </MonoTag>
        </div>

        <div style={{ padding: 36, display: 'flex', flexDirection: 'column', gap: 26 }}>
          {/* Folder Link Bar */}
          <div
            style={{
              borderRadius: 18,
              padding: 24,
              backgroundColor: '#121d1b',
              border: isLinked
                ? '1.5px solid rgba(94, 234, 212, 0.44)'
                : '1px solid rgba(255,255,255,0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div>
              <div style={{ fontSize: 16, color: '#94a3b8', marginBottom: 6 }}>
                Destination folder on disk
              </div>
              <div style={{ fontFamily: FONT_MONO, fontSize: 23, fontWeight: 600, color: '#f8fafc' }}>
                {isLinked ? 'C:\\Users\\Alex\\Lyga' : 'Select a local folder...'}
              </div>
            </div>

            <div
              style={{
                padding: '13px 22px',
                borderRadius: 12,
                backgroundColor: isLinked ? 'rgba(20, 184, 166, 0.18)' : COLORS.mintPrimary,
                border: isLinked ? '1px solid rgba(94, 234, 212, 0.5)' : 'none',
                color: isLinked ? '#5eead4' : '#042f2e',
                fontSize: 19,
                fontWeight: 700,
              }}
            >
              {isLinked ? '✓ Auto-save ON' : 'Choose folder'}
            </div>
          </div>

          {/* Local Disk Folder Contents */}
          <div
            style={{
              borderRadius: 18,
              backgroundColor: '#0e1615',
              border: '1px solid rgba(255,255,255,0.10)',
              padding: 24,
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            <div style={{ fontFamily: FONT_MONO, fontSize: 16, color: '#94a3b8' }}>
              Files on disk · C:\Users\Alex\Lyga
            </div>

            {isSaved && (
              <div
                style={{
                  padding: '18px 20px',
                  borderRadius: 14,
                  backgroundColor: 'rgba(20, 184, 166, 0.16)',
                  border: '1.5px solid rgba(94, 234, 212, 0.55)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  opacity: interpolate(savedSpring, [0, 1], [0, 1]),
                  transform: `translateY(${interpolate(savedSpring, [0, 1], [-14, 0])}px)`,
                }}
              >
                <div>
                  <div style={{ fontSize: 22, fontWeight: 700, color: '#f8fafc' }}>
                    4K_Clip_09.MOV
                  </div>
                  <div style={{ fontFamily: FONT_MONO, fontSize: 15, color: '#99f6e4' }}>
                    284 MB · Written directly to disk
                  </div>
                </div>
                <MonoTag>✓ Saved</MonoTag>
              </div>
            )}

            <div
              style={{
                padding: '16px 20px',
                borderRadius: 14,
                backgroundColor: 'rgba(255,255,255,0.03)',
                border: '1px solid rgba(255,255,255,0.06)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div>
                <div style={{ fontSize: 20, fontWeight: 600, color: '#cbd5e1' }}>
                  Studio_Shot.jpg
                </div>
                <div style={{ fontFamily: FONT_MONO, fontSize: 15, color: '#64748b' }}>
                  4.8 MB · Earlier today
                </div>
              </div>
              <MonoTag tone="slate">On disk</MonoTag>
            </div>
          </div>
        </div>
      </MineralCard>

      <StudioCursor
        frame={frame}
        waypoints={[
          { frame: 0, x: 1120, y: 620 },
          { frame: 40, x: 1605, y: 342 },
          { frame: 90, x: 1605, y: 342 },
        ]}
        clickFrames={[F_LINK_CLICK]}
      />
    </FeatureStudioStage>
  );
};
