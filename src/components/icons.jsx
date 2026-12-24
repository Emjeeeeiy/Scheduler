/* A small stroke-icon set, one consistent grammar (24×24, 2px stroke, round
   caps/joins) for everything that used to be a bare Unicode glyph. Mirrors
   NotificationBell's own BellIcon, which drew a real icon for exactly this
   reason: no character reads unambiguously, and a mixed vocabulary of glyphs
   plus one drawn icon is worse than either alone. Sizing is left to the
   caller (CSS width/height, or explicit props) rather than baked in here. */

import { useEffect, useState } from 'react'
import { clockHandAngles } from '../lib/liveFavicon.js'

/* Exported so feature-specific icon sets (the Journal editor's, which ship in a
   lazy chunk) share this one stroke grammar instead of redefining it. */
export function Icon({ children, ...props }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  )
}

/** Tick on the second boundary (like useNow's minute-boundary tick) so every
    live clock in the tree flips its second hand when the second actually
    changes, rather than drifting off a mount-time 1000ms interval. Honors
    prefers-reduced-motion by staying frozen at the mount-time reading. */
function useTickingDate(live) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!live) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    let timer
    const tick = () => {
      setNow(new Date())
      timer = setTimeout(tick, 1000 - (Date.now() % 1000) + 25)
    }
    timer = setTimeout(tick, 1000 - (Date.now() % 1000) + 25)
    return () => clearTimeout(timer)
  }, [live])
  return now
}

/** The brand mark — a clock face, echoing the "Cadence" name. Live by
    default: hour, minute, and second hands track the actual local time and
    tick every second (the macOS Clock-app treatment — every instance shows
    the real time, including the sidebar brand lockup and the sign-in
    screen). Pass `live={false}` for a frozen mark, or `now={date}` in tests
    to pin the hands without mocking timers. */
export function ClockIcon({ live = true, now: nowProp, ...props }) {
  const tickingNow = useTickingDate(live && nowProp == null)
  const now = nowProp ?? tickingNow
  const { hour, minute, second } = clockHandAngles(now)
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <line x1="12" y1="12" x2="12" y2="8.2" transform={`rotate(${hour} 12 12)`} />
      <line x1="12" y1="12" x2="12" y2="7" transform={`rotate(${minute} 12 12)`} />
      <line
        x1="12"
        y1="13.2"
        x2="12"
        y2="6.5"
        strokeWidth="1.3"
        opacity="0.55"
        transform={`rotate(${second} 12 12)`}
      />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
    </Icon>
  )
}

/* The `ic-*` classes below are motion hooks and nothing else: they carry no style
   of their own, so an icon drawn in a button, a menu or a dialog is exactly the
   static glyph. styles/icon-motion.css moves them, and only inside the shell's
   own controls (the rail, the tab bar, the top bar). */

/** Four tiles of unequal height, a bento — a dashboard is an arrangement of
    things of different weight, which four equal squares never said. */
export function DashboardIcon(props) {
  return (
    <Icon {...props}>
      <rect className="ic-tile ic-tile--1" x="3.5" y="3.5" width="7" height="9" rx="1.5" />
      <rect className="ic-tile ic-tile--2" x="13.5" y="3.5" width="7" height="5" rx="1.5" />
      <rect className="ic-tile ic-tile--3" x="3.5" y="15.5" width="7" height="5" rx="1.5" />
      <rect className="ic-tile ic-tile--4" x="13.5" y="11.5" width="7" height="9" rx="1.5" />
    </Icon>
  )
}

export function DayIcon(props) {
  return (
    <Icon {...props}>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M8 10h8M8 14h5" />
    </Icon>
  )
}

export function WeekIcon(props) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M3.5 9.5h17M8.5 9.5v10M13.5 9.5v10" />
    </Icon>
  )
}

/* The day dots are filled circles (a 2.5px round-capped dot, drawn as the shape it
   is) so each can pop on its own; the two binder rings are separate paths for the
   same reason. */
export function MonthIcon(props) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <path className="ic-ring" d="M8 3v4" />
      <path className="ic-ring ic-ring--late" d="M16 3v4" />
      <path d="M3.5 10h17" />
      <g fill="currentColor" stroke="none">
        <circle className="ic-dot ic-dot--1" cx="7.5" cy="14" r="1.25" />
        <circle className="ic-dot ic-dot--2" cx="12" cy="14" r="1.25" />
        <circle className="ic-dot ic-dot--3" cx="16.5" cy="14" r="1.25" />
        <circle className="ic-dot ic-dot--4" cx="7.5" cy="17.5" r="1.25" />
        <circle className="ic-dot ic-dot--5" cx="12" cy="17.5" r="1.25" />
        <circle className="ic-dot ic-dot--6" cx="16.5" cy="17.5" r="1.25" />
      </g>
    </Icon>
  )
}

export function TagIcon(props) {
  return (
    <Icon {...props}>
      <path d="M11.5 3.5H6a2 2 0 0 0-2 2v5.5a2 2 0 0 0 .59 1.41l7 7a2 2 0 0 0 2.82 0l5.5-5.5a2 2 0 0 0 0-2.82l-7-7a2 2 0 0 0-1.41-.59Z" />
      <circle cx="7.5" cy="7.5" r="1.1" fill="currentColor" stroke="none" />
    </Icon>
  )
}

export function RepeatIcon(props) {
  return (
    <Icon {...props}>
      <path d="M4 12a8 8 0 0 1 14.5-4.5M20 12a8 8 0 0 1-14.5 4.5" />
      <path d="M18 4v4h-4M6 20v-4h4" />
    </Icon>
  )
}

export function CloseIcon(props) {
  return (
    <Icon {...props}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Icon>
  )
}

export function ChevronLeftIcon(props) {
  return (
    <Icon {...props}>
      <path d="M15 6l-6 6 6 6" />
    </Icon>
  )
}

export function ChevronRightIcon(props) {
  return (
    <Icon {...props}>
      <path d="M9 6l6 6-6 6" />
    </Icon>
  )
}

export function ThemeSystemIcon(props) {
  return (
    <Icon {...props}>
      <rect x="3" y="4.5" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16.5V20" />
    </Icon>
  )
}

export function ThemeLightIcon(props) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="4.5" />
      <path d="M12 2.5v2.5M12 19v2.5M4.2 4.2l1.8 1.8M18 18l1.8 1.8M2.5 12H5M19 12h2.5M4.2 19.8L6 18M18 6l1.8-1.8" />
    </Icon>
  )
}

export function ThemeDarkIcon(props) {
  return (
    <Icon {...props}>
      <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5Z" />
    </Icon>
  )
}

export function WarningIcon(props) {
  return (
    <Icon {...props}>
      <path d="M12 3.5 21.5 20h-19L12 3.5Z" />
      <path d="M12 10v4" />
      <path d="M12 17.2h.01" strokeWidth="2.6" />
    </Icon>
  )
}

export function PlusIcon(props) {
  return (
    <Icon {...props}>
      <g className="ic-plus">
        <path d="M12 5v14M5 12h14" />
      </g>
    </Icon>
  )
}

/** Send, in a chat composer. */
export function ArrowUpIcon(props) {
  return (
    <Icon {...props}>
      <path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" />
    </Icon>
  )
}

/** Down, for the landing hero's scroll cue — ArrowUp's mirror. */
export function ArrowDownIcon(props) {
  return (
    <Icon {...props}>
      <path d="M12 5v14M5.5 12.5 12 19l6.5-6.5" />
    </Icon>
  )
}

/** Reveal a masked password field. */
export function EyeIcon(props) {
  return (
    <Icon {...props}>
      <path d="M2.5 12C5.5 7 8.5 5.5 12 5.5S18.5 7 21.5 12C18.5 17 15.5 18.5 12 18.5S5.5 17 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
    </Icon>
  )
}

/* The same lens struck through, rather than a second drawing with its own
   silhouette — the pair has to read as one control changing state, and at
   16px a slashed shape says "hidden" faster than a redrawn outline does. The
   iris is dropped here so the slash is the only thing inside the lens. */
export function EyeOffIcon(props) {
  return (
    <Icon {...props}>
      <path d="M2.5 12C5.5 7 8.5 5.5 12 5.5S18.5 7 21.5 12C18.5 17 15.5 18.5 12 18.5S5.5 17 2.5 12Z" />
      <path d="M4.5 4.5l15 15" />
    </Icon>
  )
}

/** A bulleted list — the full task/event index. */
export function ListIcon(props) {
  return (
    <Icon {...props}>
      {[6, 12, 18].map((y, index) => (
        <g key={y} className={`ic-row ic-row--${index + 1}`}>
          <path d={`M9 ${y}h11`} />
          <circle cx="4.5" cy={y} r="1.3" fill="currentColor" stroke="none" />
        </g>
      ))}
    </Icon>
  )
}

/** A panel with an arrow leaving it — sign out. */
export function LogOutIcon(props) {
  return (
    <Icon {...props}>
      <path d="M9.5 20H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h3.5" />
      <path d="M15 8l4 4-4 4" />
      <path d="M19 12H9" />
    </Icon>
  )
}

/** A tray catching something dropped in — the inbox stat tile. */
export function InboxIcon(props) {
  return (
    <Icon {...props}>
      <g className="ic-tray">
        <path className="ic-tray__dip" d="M4 12h4l1.5 3h5L16 12h4" />
        <path d="M5.5 6h13L20 12v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-6L5.5 6Z" />
      </g>
    </Icon>
  )
}

export function CheckIcon(props) {
  return (
    <Icon {...props}>
      <path d="M5 13l4 4L19 7" />
    </Icon>
  )
}

/** An upward line — the completion-rate stat tile. */
export function TrendIcon(props) {
  return (
    <Icon {...props}>
      <path d="M4 16l5-5 4 4 7-8" />
      <path d="M15 7h5v5" />
    </Icon>
  )
}

/** A measured run with a tick at each end — an event, which occupies a span of
    days rather than sitting on one. Deliberately not a second calendar glyph:
    MonthIcon already owns that shape, and the thing that distinguishes an
    event from a task here is the range, not the calendar. */
export function SpanIcon(props) {
  return (
    <Icon {...props}>
      <path d="M4 12h16" />
      <path d="M4 8v8" />
      <path d="M20 8v8" />
    </Icon>
  )
}

/* The one deliberate exception to the stroke grammar above: a third-party
   brand mark (Google's "G") is shown as its own real multi-colour logo on an
   OAuth button, per standard sign-in-button convention — not drawn in this
   app's own icon voice. */
export function GoogleIcon(props) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" {...props}>
      <path
        fill="#4285F4"
        d="M23.52 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.47c-.28 1.5-1.13 2.77-2.4 3.62v3h3.88c2.27-2.09 3.57-5.17 3.57-8.81z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.95-2.92l-3.88-3c-1.08.72-2.45 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.27v3.1C3.25 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.27c-.24-.72-.38-1.49-.38-2.27s.14-1.55.38-2.27v-3.1H1.27C.46 8.24 0 10.06 0 12s.46 3.76 1.27 5.37l4-3.1z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0 7.31 0 3.25 2.7 1.27 6.63l4 3.1c.95-2.85 3.6-4.98 6.73-4.98z"
      />
    </svg>
  )
}

/* Moved from NotificationBell.jsx so every drawn icon lives in one file. */
/* The body and the clapper are separate so the body can swing from its top and the
   clapper lag behind it, the way a bell does. */
export function BellIcon(props) {
  return (
    <Icon {...props}>
      <path className="ic-bell" d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path className="ic-clapper" d="M13.73 21a2 2 0 0 1-3.46 0" />
    </Icon>
  )
}

export function CameraIcon(props) {
  return (
    <Icon {...props}>
      <path d="M4 8a2 2 0 0 1 2-2h1.5l1-2h7l1 2H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z" />
      <circle cx="12" cy="12.5" r="3.5" />
    </Icon>
  )
}

export function TrashIcon(props) {
  return (
    <Icon {...props}>
      <path d="M4 7h16M9 7V4.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1V7M18 7l-.8 12.1a2 2 0 0 1-2 1.9H8.8a2 2 0 0 1-2-1.9L6 7" />
      <path d="M10 11v6M14 11v6" />
    </Icon>
  )
}

export function UserIcon(props) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20c0-3.6 3.13-6 7-6s7 2.4 7 6" />
    </Icon>
  )
}

/** Focus Mode's nav icon — a reticle, for the one thing a Pomodoro round asks
    you to do: a ring with a mark at each side, closing in on a point. */
export function FocusIcon(props) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="6.5" />
      <circle className="ic-pip" cx="12" cy="12" r="1.7" fill="currentColor" stroke="none" />
      <path className="ic-tick ic-tick--n" d="M12 2.5v4" />
      <path className="ic-tick ic-tick--s" d="M12 17.5v4" />
      <path className="ic-tick ic-tick--w" d="M2.5 12h4" />
      <path className="ic-tick ic-tick--e" d="M17.5 12h4" />
    </Icon>
  )
}

export function PlayIcon(props) {
  return (
    <Icon {...props}>
      <path d="M8 5.5v13l11-6.5-11-6.5z" strokeLinejoin="round" />
    </Icon>
  )
}

export function PauseIcon(props) {
  return (
    <Icon {...props}>
      <rect x="6" y="5" width="4" height="14" rx="1" />
      <rect x="14" y="5" width="4" height="14" rx="1" />
    </Icon>
  )
}

export function ResetIcon(props) {
  return (
    <Icon {...props}>
      <path d="M4 4v6h6" />
      <path d="M5.5 10A8 8 0 1 1 6 17.5" />
    </Icon>
  )
}

/* ------------------------------------------------------------ tag icons -- */
/* A curated set a tag can wear instead of a plain colour dot — the same set
   used everywhere a tag paints itself (see TagGlyph.jsx). Deliberately
   simple shapes: at the sizes a tag actually renders at (12–14px, next to a
   line of text) anything busier stops reading as a picture. */

export function BriefcaseIcon(props) {
  return (
    <Icon {...props}>
      <rect x="3" y="7" width="18" height="12" rx="2" />
      <path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7" />
      <path d="M3 13h18" />
    </Icon>
  )
}

export function HomeIcon(props) {
  return (
    <Icon {...props}>
      <path d="M4 11.5 12 4l8 7.5" />
      <path d="M6 10v9.5a.5.5 0 0 0 .5.5H10v-5a2 2 0 0 1 4 0v5h3.5a.5.5 0 0 0 .5-.5V10" />
    </Icon>
  )
}

export function BookIcon(props) {
  return (
    <Icon {...props}>
      <path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v16H6.5A1.5 1.5 0 0 0 5 20.5Z" />
      <path d="M5 4.5v16" />
    </Icon>
  )
}

export function HeartIcon(props) {
  return (
    <Icon {...props}>
      <path d="M12 20s-7-4.4-9.5-9C.7 7.4 2.8 4 6 4c2 0 3.5 1.2 4 2.4.5-1.2 2-2.4 4-2.4 3.2 0 5.3 3.4 3.5 7-2.5 4.6-9.5 9-9.5 9Z" />
    </Icon>
  )
}

export function WalletIcon(props) {
  return (
    <Icon {...props}>
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <path d="M3 10h18" />
      <circle cx="16.5" cy="14.5" r="1" fill="currentColor" stroke="none" />
    </Icon>
  )
}

export function PlaneIcon(props) {
  return (
    <Icon {...props}>
      <path d="M3 11 21 3l-8 18-2-8-8-2z" strokeLinejoin="round" />
    </Icon>
  )
}

export function UsersIcon(props) {
  return (
    <Icon {...props}>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5" />
      <circle cx="17.5" cy="9" r="2.3" />
      <path d="M15.7 19c.2-2.1 1.6-3.8 3.5-4.3" />
    </Icon>
  )
}

export function CoffeeIcon(props) {
  return (
    <Icon {...props}>
      <path d="M4 9h13v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Z" />
      <path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17" />
      <path d="M7 6c0-1 1-1 1-2s-1-1-1-2M11 6c0-1 1-1 1-2s-1-1-1-2" />
    </Icon>
  )
}

export function BulbIcon(props) {
  return (
    <Icon {...props}>
      <path className="ic-bulb-base" d="M9 18h6M10 21h4" />
      <path
        className="ic-bulb-body"
        d="M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.9v.2h5v-.2c0-.8.4-1.5 1-1.9A6 6 0 0 0 12 3Z"
      />
    </Icon>
  )
}

export function FlagIcon(props) {
  return (
    <Icon {...props}>
      <path d="M5 3v18" />
      <path d="M5 4h13l-3 4 3 4H5" strokeLinejoin="round" />
    </Icon>
  )
}

export function StarIcon(props) {
  return (
    <Icon {...props}>
      <path
        d="M12 3l2.6 5.8 6.4.6-4.8 4.3 1.4 6.3L12 16.9 6.4 20l1.4-6.3-4.8-4.3 6.4-.6Z"
        strokeLinejoin="round"
      />
    </Icon>
  )
}

export function DumbbellIcon(props) {
  return (
    <Icon {...props}>
      <path d="M2.5 10.5v3M4 9v6M20 9v6M21.5 10.5v3" />
      <path d="M7 12h10" />
      <path d="M7 9v6M17 9v6" />
    </Icon>
  )
}

export function PillIcon(props) {
  return (
    <Icon {...props}>
      <rect x="2" y="9" width="20" height="6" rx="3" transform="rotate(-45 12 12)" />
      <path d="M9.5 14.5l5-5" />
    </Icon>
  )
}

export function MusicNoteIcon(props) {
  return (
    <Icon {...props}>
      <path d="M9 18V5l10-2v13" />
      <circle cx="7" cy="18" r="2.2" />
      <circle cx="17" cy="16" r="2.2" />
    </Icon>
  )
}

export function CartIcon(props) {
  return (
    <Icon {...props}>
      <path d="M2.5 3h2.5l2.4 12.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.6L21 7H6" />
      <circle cx="9" cy="20" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="17" cy="20" r="1.3" fill="currentColor" stroke="none" />
    </Icon>
  )
}

export function UtensilsIcon(props) {
  return (
    <Icon {...props}>
      <path d="M7 2v7a1.5 1.5 0 0 1-3 0V2M5.5 9v13" />
      <path d="M17 2c-1.8 2.6-1.8 6.4 0 9v11" />
    </Icon>
  )
}

export function CarIcon(props) {
  return (
    <Icon {...props}>
      <path d="M3 15l1.5-5A2 2 0 0 1 6.4 8.5h11.2a2 2 0 0 1 1.9 1.5L21 15" />
      <rect x="2.5" y="15" width="19" height="4.5" rx="1.5" />
      <circle cx="7" cy="19.5" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="17" cy="19.5" r="1.6" fill="currentColor" stroke="none" />
    </Icon>
  )
}

export function PhoneIcon(props) {
  return (
    <Icon {...props}>
      <path d="M5 4h3l1.5 4-2 1.5a12 12 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A17 17 0 0 1 3 6.2 2 2 0 0 1 5 4Z" />
    </Icon>
  )
}

export function MailIcon(props) {
  return (
    <Icon {...props}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3.5 6.5l8.5 6.5 8.5-6.5" />
    </Icon>
  )
}

export function GameControllerIcon(props) {
  return (
    <Icon {...props}>
      <rect x="2.5" y="7" width="19" height="10" rx="4" />
      <path d="M7 10v4M5 12h4" />
      <circle cx="16" cy="10.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="18.5" cy="13" r="1" fill="currentColor" stroke="none" />
    </Icon>
  )
}

export function PaletteIcon(props) {
  return (
    <Icon {...props}>
      <path d="M12 3a9 8 0 1 0 0 16c1.5 0 2-1 2-2s-.5-1.5-.5-2.3c0-1 .8-1.7 1.8-1.7H17a4 4 0 0 0 4-4c0-3.3-4-6-9-6Z" />
      <circle cx="8" cy="11" r="1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="8.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="16" cy="10.5" r="1" fill="currentColor" stroke="none" />
    </Icon>
  )
}

export function GraduationCapIcon(props) {
  return (
    <Icon {...props}>
      <path d="M2 9l10-4 10 4-10 4L2 9Z" strokeLinejoin="round" />
      <path d="M6 11v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5" />
      <path d="M22 9v6" />
    </Icon>
  )
}

export function LeafIcon(props) {
  return (
    <Icon {...props}>
      <path d="M20 4C11 4 4 11 4 20c9 0 16-7 16-16Z" strokeLinejoin="round" />
      <path d="M6 18C12 12 16 8 20 4" />
    </Icon>
  )
}

export function MoonIcon(props) {
  return (
    <Icon {...props}>
      <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z" strokeLinejoin="round" />
    </Icon>
  )
}

export function LaptopIcon(props) {
  return (
    <Icon {...props}>
      <rect x="4" y="4" width="16" height="10" rx="1.5" />
      <path d="M2 18.5h20l-1.6 2.1a1 1 0 0 1-.8.4H4.4a1 1 0 0 1-.8-.4L2 18.5Z" strokeLinejoin="round" />
    </Icon>
  )
}

/** A single person — a solo meeting, a personal errand, "just me" as distinct
    from UsersIcon's pair. Reuses UserIcon's own shape (see AccountMenu) since
    it's already the app's one drawing of "a person"; a second, slightly
    different silhouette would only read as a mistake next to it. */
export function PersonIcon(props) {
  return <UserIcon {...props} />
}

export function ChurchIcon(props) {
  return (
    <Icon {...props}>
      <path d="M12 2.5v3M10.5 4h3" />
      <path d="M5 21V10.5L12 6l7 4.5V21" strokeLinejoin="round" />
      <path d="M9 21v-5a3 3 0 0 1 6 0v5" />
      <path d="M3.5 21h17" />
    </Icon>
  )
}

/* Adapted from Feather Icons' "gift" (MIT), which already draws in this same
   24x24 / stroke-2 / round-join grammar. */
export function GiftIcon(props) {
  return (
    <Icon {...props}>
      <path d="M20 12v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-9" />
      <rect x="2" y="7.5" width="20" height="5" rx="0.5" />
      <path d="M12 22V7.5" />
      <path d="M12 7.5H7.8a2.5 2.5 0 0 1 0-5C11 2.5 12 7.5 12 7.5Z" strokeLinejoin="round" />
      <path d="M12 7.5h4.2a2.5 2.5 0 0 0 0-5C13 2.5 12 7.5 12 7.5Z" strokeLinejoin="round" />
    </Icon>
  )
}

/* Feather Icons' "map-pin" (MIT), unchanged — already this exact grammar. */
export function MapPinIcon(props) {
  return (
    <Icon {...props}>
      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z" strokeLinejoin="round" />
      <circle cx="12" cy="10" r="3" />
    </Icon>
  )
}

export function UmbrellaIcon(props) {
  return (
    <Icon {...props}>
      <path d="M3 12a9 9 0 0 1 18 0Z" strokeLinejoin="round" />
      <path d="M12 3v1.5" />
      <path d="M12 12v7.5a2 2 0 0 1-3.2 1.6" />
    </Icon>
  )
}

export function PawPrintIcon(props) {
  return (
    <Icon {...props}>
      <ellipse cx="12" cy="16" rx="4.5" ry="3.3" />
      <circle cx="6" cy="10" r="1.8" fill="currentColor" stroke="none" />
      <circle cx="9.5" cy="6.5" r="1.8" fill="currentColor" stroke="none" />
      <circle cx="14.5" cy="6.5" r="1.8" fill="currentColor" stroke="none" />
      <circle cx="18" cy="10" r="1.8" fill="currentColor" stroke="none" />
    </Icon>
  )
}

export function TrophyIcon(props) {
  return (
    <Icon {...props}>
      <path d="M7 3.5h10v4.5a5 5 0 0 1-10 0V3.5Z" strokeLinejoin="round" />
      <path d="M7 4.5H4.5A2.5 2.5 0 0 0 7 9M17 4.5h2.5A2.5 2.5 0 0 1 17 9" />
      <path d="M12 13v3.5" />
      <path d="M9 17h6a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-1a1 1 0 0 1 1-1Z" strokeLinejoin="round" />
      <path d="M8.5 20.5h7" />
    </Icon>
  )
}

/* Feather Icons' "tool" (MIT), unchanged — the classic wrench glyph. */
export function WrenchIcon(props) {
  return (
    <Icon {...props}>
      <path
        d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"
        strokeLinejoin="round"
      />
    </Icon>
  )
}

/* Feather Icons' "scissors" (MIT), unchanged. */
export function ScissorsIcon(props) {
  return (
    <Icon {...props}>
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M20 4L8.12 15.88" />
      <path d="M14.47 14.48L20 20" />
      <path d="M8.12 8.12L12 12" />
    </Icon>
  )
}

export function SettingsIcon(props) {
  return (
    <Icon {...props}>
      <g className="ic-gear">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </g>
    </Icon>
  )
}

/* The whole lens is one group so it can swing from the end of its handle. */
export function SearchIcon(props) {
  return (
    <Icon {...props}>
      <g className="ic-lens">
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-4.3-4.3" />
      </g>
    </Icon>
  )
}

export function PinIcon(props) {
  return (
    <Icon {...props}>
      <path d="M12 2.5c-3.2 0-5.5 2.34-5.5 5.5 0 3.2 2.6 6.34 5.5 9.5 2.9-3.16 5.5-6.3 5.5-9.5 0-3.16-2.3-5.5-5.5-5.5Z" />
      <circle cx="12" cy="8" r="2" />
      <path d="M12 17.5V21.5" />
    </Icon>
  )
}

/** The four panes. Drawn as a window grid rather than the filled brand mark:
    an outline in the set's own stroke, labelled by the word beside it. */
export function WindowsIcon(props) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="5" width="7.5" height="6.5" rx="1" />
      <rect x="13" y="5" width="7.5" height="6.5" rx="1" />
      <rect x="3.5" y="13" width="7.5" height="6.5" rx="1" />
      <rect x="13" y="13" width="7.5" height="6.5" rx="1" />
    </Icon>
  )
}

/** An apple with its leaf — the outline grammar's version of the shape. */
export function AppleIcon(props) {
  return (
    <Icon {...props}>
      <path d="M12 7.4c-.6-2.4.7-4.3 3.2-4.9.3 2.3-1.1 4.5-3.2 4.9Z" />
      <path d="M12 7.4c-1.2-1.3-3-1.9-4.6-1.2-2.2 1-3.3 3.6-3 6.1.3 2.9 1.9 6.7 4 7.8 1.1.6 2.3.2 3.6.2s2.5.4 3.6-.2c2.1-1.1 3.7-4.9 4-7.8.3-2.5-.8-5.1-3-6.1-1.5-.7-3.3-.1-4.6 1.2Z" />
    </Icon>
  )
}

/** The robot: antennae, a domed head with two eyes, and a body on legs. */
export function AndroidIcon(props) {
  return (
    <Icon {...props}>
      <path d="M7.5 4 9 7M16.5 4 15 7" />
      <path d="M5 10.5a7 5.5 0 0 1 14 0v1H5Z" />
      <path d="M5 13.5h14V19a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19Z" />
      <circle cx="9.5" cy="9" r="0.6" />
      <circle cx="14.5" cy="9" r="0.6" />
      <path d="M9 20.5v1.5M15 20.5v1.5" />
    </Icon>
  )
}

/** A terminal prompt in a window — the generic Linux desktop. */
export function LinuxIcon(props) {
  return (
    <Icon {...props}>
      <rect x="3" y="4.5" width="18" height="15" rx="2" />
      <path d="m7 9.5 3.5 2.5L7 14.5" />
      <path d="M12.5 15.5H17" />
    </Icon>
  )
}

/** A phone slab with its home bar. */
export function SmartphoneIcon(props) {
  return (
    <Icon {...props}>
      <rect x="7" y="2.5" width="10" height="19" rx="2.5" />
      <path d="M10.5 18.5h3" />
    </Icon>
  )
}

/** The web itself: a globe with its meridians. */
export function GlobeIcon(props) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3c2.6 2.7 4 5.8 4 9s-1.4 6.3-4 9c-2.6-2.7-4-5.8-4-9s1.4-6.3 4-9Z" />
    </Icon>
  )
}

export function DownloadIcon(props) {
  return (
    <Icon {...props}>
      <path d="M12 3.5v12M7 11l5 5 5-5" />
      <path d="M4.5 19.5h15" />
    </Icon>
  )
}

export function UploadIcon(props) {
  return (
    <Icon {...props}>
      <path d="M12 20.5v-12M7 12.5l5-5 5 5" />
      <path d="M4.5 19.5h15" />
    </Icon>
  )
}

/** A ring-bound notebook — the Journal page — with lines of writing on it that
    can be drawn in again (`pathLength` is 1 so one dash length fits every line). */
export function JournalIcon(props) {
  return (
    <Icon {...props}>
      <path d="M7 3h11a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7Z" />
      <path d="M3.5 7H8" />
      <path d="M3.5 12H8" />
      <path d="M3.5 17H8" />
      <path className="ic-line ic-line--1" pathLength="1" d="M12 8h4" />
      <path className="ic-line ic-line--2" pathLength="1" d="M12 12h4" />
      <path className="ic-line ic-line--3" pathLength="1" d="M12 16h2" />
    </Icon>
  )
}
