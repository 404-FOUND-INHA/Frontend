/** 폐기 확정 도서 목록. zone이 있으면 그 자료실(회차의 자료실)을 골라 둔 채로 연다. */
export function disposedListPath(zone?: string): string {
  return zone ? `/disposed?${new URLSearchParams({ zone })}` : '/disposed'
}
