import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement> & { size?: number }

function Svg({ size = 22, children, ...rest }: IconProps): React.JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  )
}

export const ClockIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5h4" />
  </Svg>
)

export const TasksIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="3.5" y="3.5" width="17" height="17" />
    <path d="M7.5 12.5l3 3 6-7" />
  </Svg>
)

export const CalendarIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="3.5" y="5" width="17" height="15.5" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </Svg>
)

export const NotesIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M5 3.5h10l4 4v13H5z" />
    <path d="M15 3.5v4h4M8.5 12h7M8.5 15.5h7M8.5 19h4" />
  </Svg>
)

export const FocusIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <circle cx="12" cy="13" r="8" />
    <path d="M12 9v4l2.5 2.5M9.5 2.5h5" />
  </Svg>
)

export const ProgressIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M3.5 20.5h17" />
    <rect x="5" y="13" width="3.5" height="7.5" />
    <rect x="10.25" y="8.5" width="3.5" height="12" />
    <rect x="15.5" y="4" width="3.5" height="16.5" />
  </Svg>
)

export const SettingsIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M4 6.5h9M17 6.5h3M4 12h3M11 12h9M4 17.5h11M19 17.5h1" />
    <rect x="13" y="4.5" width="4" height="4" />
    <rect x="7" y="10" width="4" height="4" />
    <rect x="15" y="15.5" width="4" height="4" />
  </Svg>
)

export const CloseIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
)

export const TrashIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M4 6.5h16M9.5 6.5V4h5v2.5M6.5 6.5l1 14h9l1-14M10 10.5v6M14 10.5v6" />
  </Svg>
)

export const ChevronLeft = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M15 5l-7 7 7 7" />
  </Svg>
)

export const ChevronRight = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M9 5l7 7-7 7" />
  </Svg>
)

export const PlusIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
)

export const SearchIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <circle cx="10.5" cy="10.5" r="6" />
    <path d="M15 15l5 5" />
  </Svg>
)

export const CheckIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Svg>
)

export const RepeatIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M4 11V8h14" />
    <path d="M15 5l3 3-3 3" />
    <path d="M20 13v3H6" />
    <path d="M9 19l-3-3 3-3" />
  </Svg>
)

export const PinIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z" />
    <circle cx="12" cy="10" r="2.2" />
  </Svg>
)

export const UploadIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M12 16V4" />
    <path d="M7 9l5-5 5 5" />
    <path d="M4 15v5h16v-5" />
  </Svg>
)
