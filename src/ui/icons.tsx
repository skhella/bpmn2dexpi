/** Line icons of the app chrome, drawn on a 20 px grid in the text colour. */
import type { ReactNode } from 'react';

const PATHS: Record<string, ReactNode> = {
  chevron: <path d="M6 8l4 4 4-4" />,
  close: <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" />,
  search: <><circle cx="9" cy="9" r="5" /><path d="M13 13l4 4" /></>,
  blank: <path d="M5 2.5h6.5L15.5 6.5v11H5zM11.5 2.5v4h4M10 9.5v5M7.5 12h5" />,
  open: <path d="M2.5 16V4.5h5l1.6 2h7.4V9M2.5 16l2.3-7h13l-2.3 7z" />,
  example: <><rect x="6.5" y="6.5" width="7" height="7" rx="1.6" /><path d="M1.5 10h5M13.5 10h5M10 6.5V3h5" /></>,
  profile: <path d="M4 3h12v14H4zM7 7h6M7 10h6M7 13h3" />,
  ports: <><rect x="5" y="4" width="10" height="12" rx="2" /><circle cx="5" cy="10" r="2.1" fill="currentColor" /><circle cx="15" cy="10" r="2.1" fill="currentColor" /></>,
  materials: <path d="M8 2.5h4M8.6 2.5v5L4 15.4a1.4 1.4 0 001.2 2.1h9.6a1.4 1.4 0 001.2-2.1L11.4 7.5v-5M6 12.5h8" />,
  check: <path d="M10 2.2l6.3 2.3v4.7c0 4-2.6 7-6.3 8.6-3.7-1.6-6.3-4.6-6.3-8.6V4.5zM7 9.8l2.2 2.2L13.2 8" />,
  theme: <path d="M10 2.5a7.5 7.5 0 100 15c1.3 0 1.7-.9 1.3-1.8-.6-1.3.2-2.5 1.6-2.5h1.8a2.8 2.8 0 002.8-3c-.3-4.400-3.500-7.700-7.500-7.700zM6 10.500h.01M7.500 6.700h.01M12 6.200h.01" />,
  help: <><circle cx="10" cy="10" r="7.500" /><path d="M7.800 7.900a2.300 2.300 0 114 1.700c-.900.800-1.800 1.200-1.800 2.300M10 14.300h.01" /></>,
  export: <path d="M10 12.500V3M6.500 6.200L10 2.700l3.500 3.500M3.500 12v4.500h13V12" />,
  undo: <path d="M7 4L3.500 7.500 7 11M3.500 7.500h8a4.500 4.500 0 010 9H8" />,
  redo: <path d="M13 4l3.500 3.500L13 11M16.500 7.500h-8a4.500 4.500 0 000 9H12" />,
  minus: <path d="M5 10h10" />,
  plus: <path d="M5 10h10M10 5v10" />,
  fit: <path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4M7 7h6v6H7z" />,
  play: <path d="M6.500 4l9 6-9 6z" fill="currentColor" />,
  pause: <path d="M7 4.500v11M13 4.500v11" strokeWidth="2.600" />,
  link: <path d="M8 5H4v11h11v-4M11 3.500h5.500V9M16 4l-7 7" />,
  tour: <><circle cx="4.500" cy="15" r="2" /><circle cx="15.500" cy="5" r="2" /><path d="M6.500 15h6a2.500 2.500 0 000-5h-5a2.500 2.500 0 010-5h6" /></>,
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}
