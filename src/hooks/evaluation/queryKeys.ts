import type { EvaluationPreviewRequest } from '@/types/evaluation/preview'

export const evaluationKeys = {
  settings: () => ['evaluation', 'settings'] as const,
  /** 모든 기준의 미리보기 (무효화용). 저장하면 현재 기준이 바뀌어 모든 미리보기가 달라진다. */
  allPreviews: () => ['evaluation', 'preview'] as const,
  preview: (request: EvaluationPreviewRequest) => ['evaluation', 'preview', request] as const,
  updateSettings: () => ['evaluation', 'settings', 'update'] as const,
}
