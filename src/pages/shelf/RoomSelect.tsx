import SearchSelect from '@/components/common/SearchSelect'
import { roomParams } from './shelfPaths'
import type { MapRoom } from '@/types/scan/shelf'
import { formatRoomName } from '@/pages/scan/scanCreateForm'

type Room = Pick<MapRoom, 'zone' | 'floorNo'>

export default function RoomSelect({ rooms, selected, onSelect }: {
  rooms: Room[]
  selected: Room
  onSelect: (room: Room) => void
}) {
  const choices = rooms.map(room => ({ value: roomParams(room).toString(), label: formatRoomName(room), room }))
  return (
    <div className="shelf-map-select">
      <SearchSelect label="자료실" options={choices} value={roomParams(selected).toString()}
        onChange={value => {
          const choice = choices.find(item => item.value === value)
          if (choice) onSelect(choice.room)
        }} />
      <span className="shelf-map-room" aria-hidden="true">{formatRoomName(selected)}</span>
    </div>
  )
}
