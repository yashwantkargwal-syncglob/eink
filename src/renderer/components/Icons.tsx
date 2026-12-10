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

export const AppsIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="3.5" y="3.5" width="7" height="7" />
    <rect x="13.5" y="3.5" width="7" height="7" />
    <rect x="3.5" y="13.5" width="7" height="7" />
    <rect x="13.5" y="13.5" width="7" height="7" />
  </Svg>
)

export const HabitIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="3.5" y="3.5" width="7" height="7" />
    <rect x="13.5" y="3.5" width="7" height="7" />
    <rect x="3.5" y="13.5" width="7" height="7" />
    <path d="M14 17l2 2 4-4.5" />
  </Svg>
)

export const JournalIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M5.5 3.5h12v17h-12z" />
    <path d="M8.5 3.5v17M11 8h4M11 11.5h4" />
  </Svg>
)

export const BookIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M3 5.5c3-1 6-1 9 1v14c-3-2-6-2-9-1z" />
    <path d="M21 5.5c-3-1-6-1-9 1v14c3-2 6-2 9-1z" />
  </Svg>
)

export const WalletIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M3.5 6.5h17v13h-17z" />
    <path d="M3.5 6.5l12-3v3M15 11.5h5.5v4H15z" />
  </Svg>
)

export const HourglassIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M6 3.5h12M6 20.5h12" />
    <path d="M7.5 3.5c0 5 9 5 9 8.5s-9 3.5-9 8.5M16.5 3.5c0 5-9 5-9 8.5s9 3.5 9 8.5" />
  </Svg>
)

export const PushPinIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M9 3.5h6l-1 6 3.5 3.5h-11L10 9.5z" />
    <path d="M12 13v7.5" />
  </Svg>
)

export const SubtaskIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M6 4v9h12" />
    <path d="M14.5 9.5L18 13l-3.5 3.5" />
  </Svg>
)

export const ArrowBackIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M20 12H5" />
    <path d="M11 6l-6 6 6 6" />
  </Svg>
)

export const FolderIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M3.5 5.5h6l2 2.5h9v11.5h-17z" />
  </Svg>
)

export const MoreIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={3.2} />
  </Svg>
)

/* ---------- PDF reader ---------- */

export const PdfIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M5.5 2.5h9l4 4v15h-13z" />
    <path d="M14.5 2.5v4h4" />
    <path d="M8.5 12h7M8.5 15.5h7M8.5 19h4" />
  </Svg>
)

export const CursorIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M9 4v16M6 4h6M6 20h6" />
  </Svg>
)

export const HighlighterIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M14.5 3.5l6 6-8.5 8.5h-4v-4z" />
    <path d="M8 18l-3 3H2.5" />
    <path d="M3 21.5h18" strokeWidth={1.2} />
  </Svg>
)

export const PenIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M16 3.5l4.5 4.5L8.5 20H4v-4.5z" />
    <path d="M13.5 6l4.5 4.5" />
  </Svg>
)

export const NoteIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M3.5 3.5h17v12l-5 5h-12z" />
    <path d="M20.5 15.5h-5v5" />
    <path d="M7.5 8.5h9M7.5 12h6" />
  </Svg>
)

export const EraserIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M9 20.5l-5.5-5.5 10-10 7 7-8.5 8.5z" />
    <path d="M9 20.5h11.5M8.5 10l7 7" />
  </Svg>
)

export const MinusIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M5 12h14" />
  </Svg>
)

export const FitPageIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M3.5 8.5v-5h5M15.5 3.5h5v5M20.5 15.5v5h-5M8.5 20.5h-5v-5" />
    <rect x="8.5" y="7.5" width="7" height="9" />
  </Svg>
)

export const SpreadIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M2.5 5.5h8.5l1 1 1-1h8.5v13H13l-1 1-1-1H2.5z" />
    <path d="M12 6.5v12" />
  </Svg>
)

export const ListIcon = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M8.5 6h12M8.5 12h12M8.5 18h12" />
    <path d="M3.5 6h1M3.5 12h1M3.5 18h1" strokeWidth={2.4} />
  </Svg>
)
