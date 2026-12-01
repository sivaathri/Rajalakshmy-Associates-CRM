import React, { useId } from 'react';

/**
 * FadeArc — Gradient arc SVG spinner with a soft trailing fade.
 * Two overlapping gradient-filled arc paths create a smooth leading-edge
 * to trailing-fade motion around a circular ring.
 */
export const FadeArc = ({
  className = 'w-6 h-6 text-burgundy-800',
  duration = '0.9s',
  reverse = false,
  ...props
}) => {
  const uid = useId().replace(/:/g, '');
  const gradA = `fade-arc-a-${uid}`;
  const gradB = `fade-arc-b-${uid}`;

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="status"
      aria-label="Loading"
      className={`inline-block shrink-0 ${className}`}
      style={{
        animation: `spin ${duration} linear infinite ${reverse ? 'reverse' : 'normal'}`
      }}
      {...props}
    >
      <defs>
        <linearGradient id={gradA} x1="12" y1="2" x2="12" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="currentColor" stopOpacity="1" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.25" />
        </linearGradient>
        <linearGradient id={gradB} x1="12" y1="22" x2="12" y2="2" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.25" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* Leading solid-to-mid arc */}
      <path
        d="M12 2.25A9.75 9.75 0 0 1 21.75 12c0 5.385-4.365 9.75-9.75 9.75"
        stroke={`url(#${gradA})`}
        strokeWidth="2.75"
        strokeLinecap="round"
      />
      {/* Trailing mid-to-transparent arc */}
      <path
        d="M12 21.75A9.75 9.75 0 0 1 2.25 12c0-2.97 1.33-5.63 3.425-7.42"
        stroke={`url(#${gradB})`}
        strokeWidth="2.75"
        strokeLinecap="round"
      />
    </svg>
  );
};
