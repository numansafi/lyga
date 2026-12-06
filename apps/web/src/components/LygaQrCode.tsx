'use client';

import { useMemo } from 'react';
import { buildQrSvgModel } from '@/lib/mvp/qr-svg';

interface LygaQrCodeProps {
  value: string;
  size?: number;
}

export function LygaQrCode({ value, size = 196 }: LygaQrCodeProps) {
  const model = useMemo(() => buildQrSvgModel(value), [value]);

  if (!model) {
    return <div style={{ width: size, height: size }} />;
  }

  const {
    vbMin,
    vbSpan,
    finders,
    primaryPath,
    accentPath,
    badgeXY,
    badgeSize,
    badgeRadius,
    logoTx,
    logoTy,
    logoScale,
  } = model;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`${vbMin} ${vbMin} ${vbSpan} ${vbSpan}`}
      role="img"
      aria-label="Pair phone QR code"
      shapeRendering="geometricPrecision"
    >
      <rect x={vbMin} y={vbMin} width={vbSpan} height={vbSpan} fill="#f4f8f7" />

      {finders.map(([fx, fy]) => (
        <g key={`finder-${fx}-${fy}`}>
          <rect
            x={fx + 0.5}
            y={fy + 0.5}
            width={6}
            height={6}
            rx={1.5}
            fill="none"
            stroke="#072b28"
            strokeWidth={1}
          />
          <rect x={fx + 2} y={fy + 2} width={3} height={3} rx={0.75} fill="#072b28" />
        </g>
      ))}

      {primaryPath ? <path d={primaryPath} fill="#092e2b" /> : null}
      {accentPath ? <path d={accentPath} fill="#092e2b" /> : null}

      <rect
        x={badgeXY}
        y={badgeXY}
        width={badgeSize}
        height={badgeSize}
        rx={badgeRadius}
        fill="#f4f8f7"
      />
      <g transform={`translate(${logoTx}, ${logoTy}) scale(${logoScale})`}>
        <path
          d="M64 94L92 66v116h100l-28 28"
          fill="none"
          stroke="#115e59"
          strokeWidth={28}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}
