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

  const { vbMin, vbSpan, finders, dataPath } = model;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`${vbMin} ${vbMin} ${vbSpan} ${vbSpan}`}
      role="img"
      aria-label="Pair phone QR code"
      shapeRendering="crispEdges"
    >
      <rect x={vbMin} y={vbMin} width={vbSpan} height={vbSpan} fill="#ffffff" />

      {finders.map(([fx, fy]) => (
        <g key={`finder-${fx}-${fy}`}>
          <rect
            x={fx + 0.5}
            y={fy + 0.5}
            width={6}
            height={6}
            rx={1.0}
            fill="none"
            stroke="#072b28"
            strokeWidth={1}
          />
          <rect x={fx + 2} y={fy + 2} width={3} height={3} rx={0.45} fill="#072b28" />
        </g>
      ))}

      {dataPath ? <path d={dataPath} fill="#072b28" /> : null}
    </svg>
  );
}
