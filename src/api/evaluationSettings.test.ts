import { beforeEach, describe, expect, it } from 'vitest'
import { getEvaluationSettingsStore, resetEvaluationSettingsStore } from '@/mocks/evaluation/settingsStore'
import { ApiError, ERROR_CODE } from './ApiError'
import { getEvaluationSettings, previewEvaluationSettings, updateEvaluationSettings } from './evaluationSettings'

beforeEach(() => {
  resetEvaluationSettingsStore({ now: () => Date.parse('2026-11-27T03:00:00Z') })
})

describe('평가 설정 API', () => {
  it('조회는 저장소의 활성 설정 그대로다', async () => {
    await expect(getEvaluationSettings()).resolves.toStrictEqual(getEvaluationSettingsStore().getActive())
  })

  it('저장하면 이후 조회에 새 버전이 보인다', async () => {
    const saved = await updateEvaluationSettings({
      disposalThreshold: 55,
      weights: [
        { criterion: 'DEMAND', weight: 0.2 },
        { criterion: 'RARITY', weight: 0.2 },
        { criterion: 'DUPLICATION', weight: 0.2 },
        { criterion: 'CONTENT_VALIDITY', weight: 0.2 },
        { criterion: 'PHYSICAL_CONDITION', weight: 0.2 },
      ],
    })
    expect(saved.profileVersion).toBe('v2')
    await expect(getEvaluationSettings()).resolves.toStrictEqual(saved)
  })

  it('저장 실패는 저장소의 ApiError 그대로다', async () => {
    const error = await updateEvaluationSettings({ disposalThreshold: 50, weights: [{ criterion: 'DEMAND', weight: 1 }] }).catch(
      (e: unknown) => e,
    )
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 400, code: ERROR_CODE.EVALUATION_INVALID_WEIGHTS })
  })

  it('미리보기는 저장하지 않고 현재·요청 기준의 판정 수를 돌려준다', async () => {
    const before = getEvaluationSettingsStore().getActive()
    const result = await previewEvaluationSettings({
      disposalThreshold: 40,
      weights: before.weights.map((w) => ({ ...w })),
    })
    expect(result.sessionId).not.toBeNull()
    expect(result.preview.disposalReview).toBeGreaterThanOrEqual(result.current.disposalReview)
    expect(getEvaluationSettingsStore().getActive()).toStrictEqual(before)
  })
})
