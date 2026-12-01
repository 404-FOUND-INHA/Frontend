/** 이름의 첫 글자. 공백뿐이면 null */
export function avatarInitial(name: string | null | undefined): string | null {
  const first = name?.trim()[0]
  return first ? first.toUpperCase() : null
}
