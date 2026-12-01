import { roomParams } from './shelfPaths'
import type { MapRoom } from '@/types/scan/shelf'
import { formatRoomName } from '@/pages/scan/scanCreateForm'

type Room = Pick<MapRoom, 'zone' | 'floorNo'>

export default function RoomSelect({ rooms, selected, onSelect }: {
  rooms: Room[]
  selected: Room
  onSelect: (room: Room) => void
}) {
  return <div className="shelf-map-select">
    <select aria-label="자료실" value={roomParams(selected).toString()}
      onChange={(event) => onSelect(rooms[event.target.selectedIndex])}>
      {rooms.map((room) => {
        const value = roomParams(room).toString()
        return <option key={value} value={value}>{formatRoomName(room)}</option>
      })}
    </select>
    <span className="shelf-map-room" aria-hidden="true">{formatRoomName(selected)}</span>
  </div>
}
