import type { SVGProps } from "react";

/**
 * Stroke icons in the D09 style (rounded caps and joins, ~1.8 stroke). Decorative by default:
 * the control that holds an icon provides the accessible name.
 */
const paths = {
  download: <path d="M8 2v8M5 7l3 3 3-3M2 11v3h12v-3" />,
  search: (
    <>
      <circle cx="6.8" cy="6.8" r="4.3" />
      <path d="m10 10 3.5 3.5" />
    </>
  ),
  filters: (
    <>
      <path d="M2 4h12M2 12h12" />
      <circle cx="6" cy="4" r="2" fill="currentColor" strokeWidth="0" />
      <circle cx="10" cy="12" r="2" fill="currentColor" strokeWidth="0" />
    </>
  ),
  bookmark: <path d="M4 2.5h8v11L8 11l-4 2.5z" />,
  flag: <path d="M3.5 14V2.5M3.5 3h8.5l-1.8 3.2L12 9.5H3.5" />,
  shield: (
    <>
      <path d="M8 1.5l5.5 2v4c0 3-2.3 5.5-5.5 7-3.2-1.5-5.5-4-5.5-7v-4z" />
      <path d="M5.5 7.7l1.7 1.7 3.3-3.5" />
    </>
  ),
  external: <path d="M4 12L12 4M5 4h7v7" />,
  arrowRight: <path d="M3 8h10M9 4l4 4-4 4" />,
  arrowLeft: <path d="M13 8H3M7 4L3 8l4 4" />,
  check: <path d="M3.3 8.3l3 3 6.4-6.6" />,
  today: (
    <>
      <path d="M2.5 11.5h11" />
      <path d="M4.8 11.5a3.2 3.2 0 016.4 0" />
      <path d="M8 3.2v1.6M3.4 5.4l1.1 1.1M12.6 5.4l-1.1 1.1" />
    </>
  ),
  jobs: (
    <>
      <rect x="2.3" y="4.8" width="11.4" height="8.4" rx="2" />
      <path d="M5.8 4.8V3.9A1.4 1.4 0 017.2 2.5h1.6a1.4 1.4 0 011.4 1.4v.9" />
    </>
  ),
  applications: <path d="M14 2L1.8 7l4.6 1.8L14 2 7.4 9.6l.2 4.2 2.2-2.8 2.8 2z" />,
  interviews: (
    <>
      <rect x="2.3" y="3.3" width="11.4" height="10.2" rx="2" />
      <path d="M2.3 6.7h11.4M5.4 2v2.4M10.6 2v2.4" />
    </>
  ),
  profile: (
    <>
      <circle cx="8" cy="5.4" r="2.6" />
      <path d="M3 13.6c.7-2.3 2.7-3.6 5-3.6s4.3 1.3 5 3.6" />
    </>
  ),
  refresh: (
    <>
      <path d="M13.2 7.2A5.2 5.2 0 003.9 4.6L2.8 5.8" />
      <path d="M2.8 2.8v3h3M2.8 8.8a5.2 5.2 0 009.3 2.6l1.1-1.2" />
      <path d="M13.2 13.2v-3h-3" />
    </>
  ),
  offline: (
    <>
      <path d="M2 2l12 12" />
      <path d="M5.3 8.6a4 4 0 013.3-1M3 6.2a7.3 7.3 0 012.9-1.6M13 6.2a7.3 7.3 0 00-4.3-2M11 8.9a4 4 0 00-.6-.6" />
      <circle cx="8" cy="11.8" r=".4" />
    </>
  ),
  telegram: <path d="M14.5 2L1.5 7.2l4.6 1.7L14.5 2 7.6 10l.2 4 2.3-2.9 3 2.2z" />,
  phone: (
    <path d="M3.2 1.8h2.6l1.2 3.3-1.6 1.1a8 8 0 004.4 4.4l1.1-1.6 3.3 1.2v2.6a1.5 1.5 0 01-1.6 1.4A12.4 12.4 0 011.8 3.4a1.5 1.5 0 011.4-1.6z" />
  ),
  mail: (
    <>
      <rect x="1.8" y="3.2" width="12.4" height="9.6" rx="2" />
      <path d="M2.2 4.2L8 8.6l5.8-4.4" />
    </>
  ),
  message: <path d="M2.5 3h11v7.5H7l-3 2.5v-2.5H2.5z" />,
  form: (
    <>
      <rect x="2.5" y="1.8" width="11" height="12.4" rx="2" />
      <path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3" />
    </>
  ),
  briefcase: (
    <>
      <rect x="1.8" y="4.5" width="12.4" height="9" rx="2" />
      <path d="M5.5 4.5V3.2a1 1 0 011-1h3a1 1 0 011 1v1.3M1.8 8.5h12.4" />
    </>
  ),
  lock: (
    <>
      <rect x="3" y="7" width="10" height="7" rx="1.8" />
      <path d="M5.2 7V5.2a2.8 2.8 0 015.6 0V7" />
    </>
  ),
  plus: <path d="M3 8h10M8 3v10" />,
  minus: <path d="M3 8h10" />,
  chevronRight: <path d="M6 3.5L10.5 8 6 12.5" />,
  close: <path d="M4 4l8 8M12 4l-8 8" />,
  upload: <path d="M8 10.5V2.5M4.8 5.5L8 2.3l3.2 3.2M2.5 10v2.2c0 .7.6 1.3 1.3 1.3h8.4c.7 0 1.3-.6 1.3-1.3V10" />,
  camera: (
    <>
      <path d="M2 5.3c0-.7.6-1.3 1.3-1.3h1.9l1.1-1.6h3.4L10.8 4h1.9c.7 0 1.3.6 1.3 1.3v6.4c0 .7-.6 1.3-1.3 1.3H3.3c-.7 0-1.3-.6-1.3-1.3z" />
      <circle cx="8" cy="8.4" r="2.3" />
    </>
  ),
  document: (
    <>
      <path d="M4 1.8h5.2L12.5 5v8.2c0 .6-.5 1-1 1h-7c-.6 0-1-.4-1-1V2.8c0-.6.4-1 1-1z" />
      <path d="M9 2v3.3h3.3M5.8 8.3h4.4M5.8 10.8h3" />
    </>
  ),
  edit: <path d="M10.3 2.7l3 3L6 13H3v-3zM8.8 4.2l3 3" />,
  signOut: (
    <>
      <path d="M6.5 13.5H4a1.5 1.5 0 01-1.5-1.5V4A1.5 1.5 0 014 2.5h2.5" />
      <path d="M10.5 11l3-3-3-3M13.5 8H6" />
    </>
  ),
  bell: (
    <>
      <path d="M3.2 11.8h9.6c-.9-1-1.4-2-1.4-3.5V6.5a3.4 3.4 0 0 0-6.8 0v1.8c0 1.5-.5 2.5-1.4 3.5z" />
      <path d="M6.6 13.4a1.5 1.5 0 0 0 2.8 0" />
    </>
  ),
  pause: (
    <>
      <path d="M5.5 3v10M10.5 3v10" />
    </>
  ),
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 16, strokeWidth = 1.8, ...props }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {paths[name]}
    </svg>
  );
}
