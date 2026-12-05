import { BOOK_CATEGORIES } from '@/pages/settings/settingsView'
import { lifecycleLabels, loanLabels } from './bookText'

export const viewLabels = { CANDIDATE: '폐기 후보', CONFIRMED: '폐기 확정' } as const
export const sortLabels = { RECENT: '최근 등록순', TITLE: '제목순', CALL_NUMBER: '청구기호순', YEAR: '최신 발행순' }

export function optionKey<T extends string>(options: Record<T, string>, value: string | null) {
  return value && Object.hasOwn(options, value) ? value as T : undefined
}

function readYear(value: string | null) {
  return value && /^\d{1,4}$/.test(value) && Number(value) > 0 ? Number(value) : undefined
}

export function readFilters(params: URLSearchParams) {
  const status = optionKey(lifecycleLabels, params.get('status'))
  const loan = optionKey(loanLabels, params.get('loan'))
  const view = optionKey(viewLabels, params.get('view'))
  const category = BOOK_CATEGORIES.find((item) => item.code[0] === params.get('category'))
  const fromYear = readYear(params.get('fromYear'))
  const toYear = readYear(params.get('toYear'))
  const tags = {
    status: status && lifecycleLabels[status],
    loan: loan && loanLabels[loan],
    view: view && viewLabels[view],
    category: category?.name,
    fromYear: fromYear && `${fromYear}년부터`,
    toYear: toYear && `${toYear}년까지`,
  }
  return {
    tags: Object.entries(tags).filter(([, label]) => label),
    filter: {
      lifecycleStatus: status, loanStatus: loan, view: view ?? 'ALL' as const,
      category: category?.code[0], fromYear, toYear,
    },
  }
}
