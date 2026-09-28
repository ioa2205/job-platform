import type { SVGProps } from "react";

/**
 * Stroke icons in the D09 style (rounded caps and joins, ~1.8 stroke). Decorative by default:
 * the control that holds an icon provides the accessible name.
 */
const paths = {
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
  signOut: (
    <>
      <path d="M6.5 13.5H4a1.5 1.5 0 01-1.5-1.5V4A1.5 1.5 0 014 2.5h2.5" />
      <path d="M10.5 11l3-3-3-3M13.5 8H6" />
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
