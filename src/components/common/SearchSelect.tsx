import { Combobox } from '@base-ui/react/combobox'
import { Check, ChevronDown, Search } from 'lucide-react'
import { useMonitor } from '@/monitor/useMonitor'
import './searchSelect.css'

interface Option {
  value: string
  label: string
  disabledReason?: string
}

interface Props {
  label: string
  id?: string
  describedBy?: string
  placeholder?: string
  options: Option[]
  value: string
  onChange: (value: string) => void
}

/** Keep the displayed room name independent of the URL key, which also includes the floor. */
export default function SearchSelect({ label, options, value, onChange, id, describedBy, placeholder }: Props) {
  const monitor = useMonitor()
  const chosen = options.find(item => item.value === value)
  if (!monitor) {
    return (
      <select id={id} aria-describedby={describedBy} aria-label={label} value={value} onChange={event => onChange(event.target.value)}>
        {options.map(item => <option key={item.value} value={item.value} disabled={!!item.disabledReason}>{item.label}</option>)}
      </select>
    )
  }

  return (
    <Combobox.Root items={options} value={chosen ?? null}
      itemToStringLabel={item => item.label}
      isItemEqualToValue={(item, selected) => item.value === selected.value}
      onValueChange={item => { if (item && !item.disabledReason) onChange(item.value) }}>
      <Combobox.Trigger id={id} aria-describedby={describedBy} className="search-select" data-placeholder={!chosen} aria-label={label + ', ' + (chosen?.label ?? '선택')}>
        <span>{chosen?.label ?? placeholder ?? label + ' 선택'}</span>
        <ChevronDown size={17} aria-hidden />
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner className="search-positioner" align="start" sideOffset={6}>
          <Combobox.Popup className="search-popup">
            <div className="search-input">
              <Search size={17} aria-hidden />
              <Combobox.Input aria-label={label + ' 검색'} placeholder={label + ' 검색'} />
            </div>
            <Combobox.Empty className="search-empty">검색 결과가 없습니다.</Combobox.Empty>
            <Combobox.List className="search-options">
              {(item: Option) => (
                <Combobox.Item key={item.value} value={item} disabled={!!item.disabledReason}>
                  <span>{item.label}</span>
                  {item.disabledReason && <small>{item.disabledReason}</small>}
                  <Combobox.ItemIndicator><Check size={17} aria-hidden /></Combobox.ItemIndicator>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  )
}
