import { Tooltip } from '@base-ui/react/tooltip'
import { motion } from 'motion/react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { roomLink, roomName, roomTicks, sortRooms, type RoomOrder } from '@/pages/books/dashboardRooms'
import type { CatalogStatistics } from '@/types/bookCatalog'
import { countShares } from './countShares'

export default function RoomDistribution({ rooms, total }: {
  rooms: CatalogStatistics['rooms']
  total: number
}) {
  const [order, setOrder] = useState<RoomOrder>('count')
  const sorted = sortRooms(rooms, order)
  const shares = countShares(sorted.map(room => room.count), total)
  const ticks = roomTicks(rooms)

  return (
    <section className="bd-distribution" aria-labelledby="bd-room-title">
      <div className="bd-room-heading">
        <h2 id="bd-room-title">자료실별 도서 분포</h2>
        {rooms.length > 1 && (
          <div className="bd-order" role="group" aria-label="자료실 정렬">
            <button type="button" aria-pressed={order === 'count'} onClick={() => setOrder('count')}>권수순</button>
            <button type="button" aria-pressed={order === 'name'} onClick={() => setOrder('name')}>이름순</button>
          </div>
        )}
      </div>
      {rooms.length === 0 ? <p>등록된 도서가 없습니다.</p> : (
        <div className="bd-plot">
          <div className="bd-axis" aria-hidden="true">
            {ticks.map(tick => <span key={tick}>{tick.toLocaleString('ko-KR')}</span>)}
          </div>
          <ul className="bd-columns" aria-live="polite">
            {sorted.map((room, index) => {
              const to = roomLink(room)
              const name = roomName(room)
              const floor = room.zone && room.floorNo !== null ? `${room.floorNo}층` : null
              return (
                <motion.li key={to} layout="position" layoutDependency={order}>
                  <Tooltip.Root trackCursorAxis="both" disableHoverablePopup>
                    <Tooltip.Trigger delay={160} closeOnClick={false} render={<Link to={to} />}>
                      <span className="bd-meter">
                        <span className="bd-fill" data-unassigned={!room.zone && room.shelfId === null}
                          style={{ height: `${room.count / ticks[0] * 100}%` }}>
                          <motion.i aria-hidden="true" initial={{ scaleY: 0 }} animate={{ scaleY: 1 }}
                            style={{ originY: 1 }} transition={{ delay: Math.min(index, 6) * 0.035, duration: 0.36 }} />
                          <strong>{room.count.toLocaleString('ko-KR')}권</strong>
                        </span>
                      </span>
                      <span className="bd-room-name" style={{ wordBreak: name.includes(' ') ? 'keep-all' : 'normal' }}>{name}</span>
                      <span className="bd-room-share">
                        {floor && <span>{floor}</span>}
                        {shares && <span>{shares[index]}</span>}
                      </span>
                    </Tooltip.Trigger>
                    <Tooltip.Portal>
                      <Tooltip.Positioner className="tool-tip bd-room-tip" sideOffset={12} collisionPadding={8}>
                        <Tooltip.Popup>
                          {name} {floor} · {room.count.toLocaleString('ko-KR')}권{shares && ` (${shares[index]})`}
                        </Tooltip.Popup>
                      </Tooltip.Positioner>
                    </Tooltip.Portal>
                  </Tooltip.Root>
                </motion.li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}
