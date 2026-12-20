type VoxaLogoProps = {
  size?: number;
  className?: string;
};

/** Official red Voxa emblem matching the desktop icon and website. */
export function VoxaLogo({ size = 28, className = '' }: VoxaLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id="voxa-logo-grad" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ff4d5e" />
          <stop offset="52%" stopColor="#dc2626" />
          <stop offset="100%" stopColor="#88131d" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#voxa-logo-grad)" />
      <rect x="3" y="3" width="58" height="58" rx="15" stroke="rgba(255,255,255,0.22)" strokeWidth="1.5" />
      <path
        d="M17 18.5 L32 46.5 L47 18.5"
        stroke="#FFFFFF"
        strokeWidth="7.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
