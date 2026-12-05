export const bookKeys = {
  /** 도서 원장에 딸린 모든 조회 (무효화용) */
  all: () => ['books'] as const,
  catalog: () => ['books', 'catalog'] as const,
  inspections: (bookId: number) => ['books', 'inspections', bookId] as const,
  /**
   * 더보기로 이어 받는 검색. 검색 대화상자의 쪽 단위 조회(['books', 'search', 검색어, 쪽])와 받는 모양이 달라 쪽 자리를
   * 'infinite'로 구분한다. 상세 키는 도서 상세 화면과 같다.
   */
  search: (keyword: string) => ['books', 'search', keyword.trim(), 'infinite'] as const,
  detail: (bookId: number) => ['books', 'detail', bookId] as const,
  allConditionReports: () => ['books', 'conditionReports'] as const,
  conditionReports: (bookId: number) => ['books', 'conditionReports', bookId] as const,
  /** 오손 기록 등록 mutation */
  createConditionReport: (bookId: number) => ['books', 'createConditionReport', bookId] as const,
}
