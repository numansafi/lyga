'use client';

import { useId, useMemo } from 'react';
import { buildCipherSealTicks } from '@/lib/mvp/cipher-seal';

export interface CipherSealAvatarProps {
  seed: string;
  initial: string;
  isPro: boolean;
  size?: number;
  className?: string;
  ringClassName?: string;
}

export function CipherSealAvatar({
  seed,
  initial,
  isPro,
  size = 34,
  className,
  ringClassName,
}: CipherSealAvatarProps) {
  const gradId = useId();
  const ticks = useMemo(() => buildCipherSealTicks(seed, isPro), [seed, isPro]);
  const fontSize = Math.round(size * 0.42);

  return (
    <span
      className={className}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        flexShrink: 0,
      }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className={ringClassName}
      >
        <defs>
          <radialGradient
            id={gradId}
            cx="0"
            cy="0"
            r="1"
            gradientUnits="userSpaceOnUse"
            gradientTransform="translate(24 20) rotate(52) scale(34)"
          >
            <stop stopColor={isPro ? '#134e4a' : '#1e293b'} />
            <stop offset="1" stopColor="#091110" />
          </radialGradient>
        </defs>
        <circle
          cx="32"
          cy="32"
          r="22"
          fill="#0b1514"
          stroke={isPro ? 'rgba(45, 212, 191, 0.34)' : 'rgba(255, 255, 255, 0.14)'}
          strokeWidth="1.2"
        />
        <circle cx="32" cy="32" r="18.5" fill={`url(#${gradId})`} />
        {ticks.map((tick, idx) => (
          <line
            key={idx}
            x1={tick.x1}
            y1={tick.y1}
            x2={tick.x2}
            y2={tick.y2}
            stroke={tick.stroke}
            strokeWidth={tick.strokeWidth}
            strokeLinecap="round"
          />
        ))}
      </svg>
      <span
        style={{
          position: 'absolute',
          inset: 0,
          display: 'grid',
          placeItems: 'center',
          fontSize,
          fontWeight: 750,
          color: '#f0fdfa',
          letterSpacing: '-0.02em',
          lineHeight: 1,
          pointerEvents: 'none',
        }}
      >
        {initial}
      </span>
    </span>
  );
}
