export function BrandLogo({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 512 512"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id="p2p-bg" x1="0" y1="0" x2="512" y2="512" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#18142C" />
          <stop offset="100%" stopColor="#09090F" />
        </linearGradient>
        <linearGradient id="p2p-l" x1="72" y1="120" x2="296" y2="380" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#A78BFA" />
          <stop offset="100%" stopColor="#EC4899" />
        </linearGradient>
        <linearGradient id="p2p-r" x1="216" y1="120" x2="440" y2="380" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#EC4899" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
        <linearGradient id="p2p-w" x1="128" y1="256" x2="384" y2="256" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#DDD6FE" />
          <stop offset="50%" stopColor="#F9A8D4" />
          <stop offset="100%" stopColor="#FDE68A" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="124" fill="url(#p2p-bg)" />
      <rect
        x="12"
        y="12"
        width="488"
        height="488"
        rx="112"
        stroke="url(#p2p-r)"
        strokeOpacity="0.45"
        strokeWidth="12"
      />
      <path
        d="M188 144c54 0 98 44 98 98s-44 98-98 98c-16 0-31-4-44-11l-46 18 13-44c-13-16-21-38-21-61 0-54 44-98 98-98z"
        stroke="url(#p2p-l)"
        strokeWidth="28"
        strokeLinejoin="round"
      />
      <path
        d="M324 144c-54 0-98 44-98 98s44 98 98 98c16 0 31-4 44-11l46 18-13-44c13-16 21-38 21-61 0-54-44-98-98-98z"
        stroke="url(#p2p-r)"
        strokeWidth="28"
        strokeLinejoin="round"
      />
      <path
        d="M132 242h34l18-34 26 68 24-68 22 68 22-68 26 68 18-34h58"
        stroke="url(#p2p-w)"
        strokeWidth="20"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
