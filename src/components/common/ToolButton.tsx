import { Tooltip } from '@base-ui/react/tooltip'
import type { LucideIcon } from 'lucide-react'
import { useMonitor } from '@/monitor/useMonitor'

interface Props {
  label: string
  icon: LucideIcon
  pressed?: boolean
  disabled?: boolean
  onClick: () => void
}

export default function ToolButton({ label, icon: Icon, pressed, disabled, onClick }: Props) {
  const monitor = useMonitor()
  const button = (
    <button type="button" aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      <Icon size={18} aria-hidden />
    </button>
  )
  if (!monitor || disabled) return button
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={button} />
      <Tooltip.Portal>
        <Tooltip.Positioner side="bottom" sideOffset={7} className="tool-tip">
          <Tooltip.Popup>{label}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}
