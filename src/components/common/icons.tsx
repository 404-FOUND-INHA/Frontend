import {
  House, ClipboardCheck, List, Settings, ArrowLeft, User, Search, Info, ChevronRight,
  MapPin, Plus, ChevronDown, Calendar, PanelsTopLeft, Check, Clock, CircleCheck, RotateCcw,
  Lock, TriangleAlert, Ban, RefreshCw, Equal, TrendingUp, TrendingDown, type LucideIcon,
} from 'lucide-react'

interface IconProps {
  size?: number
  strokeWidth?: number
}

function icon(Icon: LucideIcon) {
  return function CommonIcon({ size = 22, strokeWidth = 1.9 }: IconProps) {
    return <Icon size={size} strokeWidth={strokeWidth} aria-hidden="true" focusable="false" />
  }
}

export const HomeIcon = icon(House)
export const ClipboardCheckIcon = icon(ClipboardCheck)
export const DocumentListIcon = icon(List)
export const SettingsIcon = icon(Settings)
export const ArrowLeftIcon = icon(ArrowLeft)
export const UserIcon = icon(User)
export const SearchIcon = icon(Search)
export const InfoIcon = icon(Info)
export const ChevronRightIcon = icon(ChevronRight)
export const MapPinIcon = icon(MapPin)
export const PlusIcon = icon(Plus)
export const ChevronDownIcon = icon(ChevronDown)
export const CalendarIcon = icon(Calendar)
export const ShelfIcon = icon(PanelsTopLeft)
export const CheckIcon = icon(Check)
export const ClockIcon = icon(Clock)
export const CheckCircleIcon = icon(CircleCheck)
export const RotateCcwIcon = icon(RotateCcw)
export const LockIcon = icon(Lock)
export const AlertTriangleIcon = icon(TriangleAlert)
export const BanIcon = icon(Ban)
export const SyncCheckIcon = icon(RefreshCw)
export const EqualsIcon = icon(Equal)
export const TrendingUpIcon = icon(TrendingUp)
export const TrendingDownIcon = icon(TrendingDown)
