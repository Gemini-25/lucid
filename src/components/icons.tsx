/** 인라인 SVG 아이콘 모음 (24x24, stroke=currentColor) */
import type { ReactNode, SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement>

function base(children: ReactNode, props: IconProps, filled = false) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  )
}

export const IconHome = (p: IconProps) =>
  base(
    <>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5" />
    </>,
    p,
  )

export const IconBook = (p: IconProps) =>
  base(
    <>
      <path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z" />
      <path d="M4 21a2 2 0 0 1 2-2h13v2H6" />
      <path d="M9 7.5h6M9 11h4" />
    </>,
    p,
  )

export const IconTarget = (p: IconProps) =>
  base(
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
    </>,
    p,
  )

export const IconMoon = (p: IconProps) => base(<path d="M20.5 14.2A8.5 8.5 0 1 1 9.8 3.5a7 7 0 0 0 10.7 10.7z" />, p)

export const IconMore = (p: IconProps) =>
  base(
    <>
      <circle cx="5" cy="12" r="1.6" fill="currentColor" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" />
      <circle cx="19" cy="12" r="1.6" fill="currentColor" />
    </>,
    p,
  )

export const IconPlus = (p: IconProps) => base(<path d="M12 5v14M5 12h14" />, p)

export const IconBack = (p: IconProps) => base(<path d="M15 5l-7 7 7 7" />, p)

export const IconChevron = (p: IconProps) => base(<path d="M9 5l7 7-7 7" />, p)

export const IconCheck = (p: IconProps) => base(<path d="M5 12.5l4.5 4.5L19 7.5" />, p)

export const IconClose = (p: IconProps) => base(<path d="M6 6l12 12M18 6L6 18" />, p)

export const IconTrash = (p: IconProps) =>
  base(
    <>
      <path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13" />
      <path d="M10 11v6M14 11v6" />
    </>,
    p,
  )

export const IconEdit = (p: IconProps) =>
  base(
    <>
      <path d="M4 20h4L19 9l-4-4L4 16z" />
      <path d="M13.5 6.5l4 4" />
    </>,
    p,
  )

export const IconSearch = (p: IconProps) =>
  base(
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </>,
    p,
  )

export const IconBell = (p: IconProps) =>
  base(
    <>
      <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2.5h-15z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
    </>,
    p,
  )

export const IconChart = (p: IconProps) => base(<path d="M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3" />, p)

export const IconCalendar = (p: IconProps) =>
  base(
    <>
      <rect x="4" y="5.5" width="16" height="14.5" rx="2" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
    </>,
    p,
  )

export const IconSettings = (p: IconProps) =>
  base(
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" />
    </>,
    p,
  )

export const IconInfo = (p: IconProps) =>
  base(
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6" />
      <circle cx="12" cy="7.6" r="0.9" fill="currentColor" />
    </>,
    p,
  )

export const IconStar = (p: IconProps) =>
  base(<path d="M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9 6.6 19.8l1.1-6.1L3.2 9.4l6.1-.8z" />, p, true)

export const IconPlay = (p: IconProps) => base(<path d="M7 4.5v15l12.5-7.5z" />, p, true)

export const IconPause = (p: IconProps) => base(<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />, p, true)

export const IconStop = (p: IconProps) => base(<rect x="6" y="6" width="12" height="12" rx="2" />, p, true)

export const IconSparkle = (p: IconProps) =>
  base(
    <>
      <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
      <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
    </>,
    p,
  )

export const IconEye = (p: IconProps) =>
  base(
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </>,
    p,
  )

export const IconSound = (p: IconProps) =>
  base(
    <>
      <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" />
      <path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />
    </>,
    p,
  )

/** 말하는 사람: 음성 안내. (IconSound 는 소리 신호 자체를 뜻하므로 따로 둡니다) */
export const IconVoice = (p: IconProps) =>
  base(
    <>
      <circle cx="9.5" cy="8" r="3.5" />
      <path d="M3.5 20v-.5A5.5 5.5 0 0 1 9 14h1a5.5 5.5 0 0 1 5.5 5.5v.5" />
      <path d="M16.5 5.5a3.5 3.5 0 0 1 0 5M19 3a7 7 0 0 1 0 10" />
    </>,
    p,
  )

export const IconAlarm = (p: IconProps) =>
  base(
    <>
      <circle cx="12" cy="13" r="7.5" />
      <path d="M12 9v4.2l2.6 1.6M4.5 5.5L7 3.5M19.5 5.5L17 3.5" />
    </>,
    p,
  )

export const IconShield = (p: IconProps) =>
  base(
    <>
      <path d="M12 3l7.5 2.8V11c0 4.6-3 8.2-7.5 10-4.5-1.8-7.5-5.4-7.5-10V5.8z" />
      <path d="M9 12l2.2 2.2L15.2 10" />
    </>,
    p,
  )

export const IconDownload = (p: IconProps) => base(<path d="M12 4v11M7.5 11L12 15.5 16.5 11M5 20h14" />, p)

export const IconUpload = (p: IconProps) => base(<path d="M12 16V5M7.5 9L12 4.5 16.5 9M5 20h14" />, p)

export const IconHand = (p: IconProps) =>
  base(
    <path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5v-1a1.5 1.5 0 0 1 3 0V11m0-5.5a1.5 1.5 0 0 1 3 0V12m0-3a1.5 1.5 0 0 1 3 0v5.5a7 7 0 0 1-7 7h-.8a6 6 0 0 1-4.6-2.2L4 15.2a1.6 1.6 0 0 1 2.4-2.1L8 14.6" />,
    p,
  )
