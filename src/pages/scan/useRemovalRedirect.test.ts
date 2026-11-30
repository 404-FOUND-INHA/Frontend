import { MutationObserver, QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { scanKeys } from '@/hooks/scan/queryKeys'
import { deleteScanSessionMutationOptions } from '@/hooks/scan/useDeleteScanSession'
import { resetScanStore } from '@/mocks/scan/store'
import { useRemovalRedirect } from './useRemovalRedirect'

// 화면의 목록 이동 연결. 렌더러 없이 확인하려고 effect·router·client만 대신하고 삭제 mutation은 실제로 실행한다.

const mocks = vi.hoisted(() => ({
  effects: [] as (() => void | (() => void))[],
  navigate: vi.fn(),
  client: null as unknown,
}))

vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useLayoutEffect: (effect: () => void | (() => void)) => void mocks.effects.push(effect),
}))
vi.mock('react-router-dom', async (original) => ({
  ...(await original<typeof import('react-router-dom')>()),
  useNavigate: () => mocks.navigate,
}))
vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<typeof import('@tanstack/react-query')>()),
  useQueryClient: () => mocks.client,
}))

let client: QueryClient

beforeEach(() => {
  client = new QueryClient()
  mocks.client = client
  mocks.effects.length = 0
  mocks.navigate.mockClear()
  resetScanStore()
})

afterEach(() => {
  client.clear()
})

/** mock 모드(권한 확인 없음)의 실제 삭제 mutation */
async function removeSession(id: number) {
  client.setQueryData(scanKeys.session(id), { id, sessionName: '지울 회차', status: 'IN_PROGRESS' })
  await new MutationObserver(client, deleteScanSessionMutationOptions(client, id)).mutate('delete')
}

describe('삭제된 회차 화면의 목록 이동', () => {
  it('지금 회차가 삭제되면 알림과 함께 목록으로 한 번 바꿔 간다', async () => {
    useRemovalRedirect(1)
    const cleanup = mocks.effects[0]()

    await removeSession(1)

    expect(mocks.navigate.mock.calls).toEqual([
      [
        '/scan',
        { replace: true, state: { removed: { outcome: 'deleted', sessionName: '지울 회차' } }, flushSync: true },
      ],
    ])
    cleanup?.()
  })

  it('다른 회차의 화면이거나 화면을 벗어났으면 옮기지 않는다', async () => {
    useRemovalRedirect(2)
    mocks.effects[0]()
    useRemovalRedirect(1)
    const leave = mocks.effects[1]()
    leave?.()

    await removeSession(1)

    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('올바르지 않은 회차 주소에서는 지켜보지 않는다', () => {
    useRemovalRedirect(null)

    expect(mocks.effects[0]()).toBeUndefined()
    expect(client.getMutationCache().hasListeners()).toBe(false)
  })
})
