import type { EvaluationPreviewRequest } from '@/types/evaluation/preview'

export const evaluationKeys = {
  settings: () => ['evaluation', 'settings'] as const,
  /** 모든 기준의 미리보기 (무효화용). 저장하면 현재 기준이 바뀌어 모든 미리보기가 달라진다. */
  allPreviews: () => ['evaluation', 'preview'] as const,
  /**
   * 미리보기의 current는 활성 기준으로 계산하므로 키에 활성 기준 버전을 넣는다. 저장해 활성 기준이 바뀌면 다른 키가 되어,
   * 저장 전 기준으로 계산한 결과(진행 중이던 요청 포함)를 저장 후의 현재 값으로 쓰지 않는다.
   */
  preview: (request: EvaluationPreviewRequest, activeVersion: string | null) =>
    ['evaluation', 'preview', activeVersion, request] as const,
  updateSettings: () => ['evaluation', 'settings', 'update'] as const,
}
