import type { CSSProperties } from 'react';

export type ShuffleMode = 'off' | 'shuffle' | 'smart';

export interface ShuffleIconProps {
  mode: ShuffleMode;
  className?: string;
  style?: CSSProperties;
}

export function ShuffleIcon({ mode, className, style }: ShuffleIconProps) {
  return (
    <svg
      viewBox="0 0 24 25"
      width="20"
      height="20"
      className={className}
      style={{ color: 'currentColor', transition: 'transform 0.18s ease, opacity 0.18s ease', ...style }}
      aria-hidden="true"
    >
      {mode === 'smart' ? (
        <>
          <path
            fill="currentColor"
            d="M5 0.6 C5.25 2.75 6.45 3.95 8.6 4.2 C6.45 4.45 5.25 5.65 5 7.8 C4.75 5.65 3.55 4.45 1.4 4.2 C3.55 3.95 4.75 2.75 5 0.6 Z"
          />
          <path
            d="M3 19.2 H6.3 C7.9 19.2 9.3 18.4 10.2 17 L13.8 12.2 C14.7 10.8 16.1 10 17.7 10 H20.5"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <path d="M17.7 7.3 L21 10 L17.7 12.7" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path
            d="M3 11.2 H6.3 C7.8 11.2 9.1 11.9 10 13.1 L13.8 17 C14.7 18.4 16.1 19.2 17.7 19.2 H20.5"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <path d="M17.7 16.5 L21 19.2 L17.7 21.9" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <circle cx="12" cy="23.6" r="1.35" fill="currentColor" />
        </>
      ) : (
        <>
          <path
            d="M3 18.5 H6.3 C7.9 18.5 9.3 17.7 10.2 16.3 L13.8 10.7 C14.7 9.3 16.1 8.5 17.7 8.5 H20.5"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <path d="M17.6 5.6 L21 8.5 L17.6 11.4" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path
            d="M3 8.5 H6.3 C7.9 8.5 9.3 9.3 10.2 10.7 L13.8 16.3 C14.7 17.7 16.1 18.5 17.7 18.5 H20.5"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <path d="M17.6 15.6 L21 18.5 L17.6 21.4" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {mode === 'shuffle' && <circle cx="12" cy="23.4" r="1.35" fill="currentColor" />}
        </>
      )}
    </svg>
  );
}