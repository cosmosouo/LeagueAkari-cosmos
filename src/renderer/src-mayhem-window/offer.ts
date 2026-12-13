export const DESTINY_ID = 3081

function normalize(value: string) {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
}

function oneCharacterOff(text: string, name: string) {
  if (Math.abs(text.length - name.length) > 1 || Math.min(text.length, name.length) < 4)
    return false
  let index = 0
  while (index < text.length && text[index] === name[index]) index++
  return (
    text.slice(index + Number(text.length >= name.length)) ===
    name.slice(index + Number(name.length >= text.length))
  )
}

export function matchOffer(
  titles: readonly string[],
  catalog: readonly { id: number; name: string }[]
) {
  const entries = catalog.map(({ id, name }) => ({ id, name: normalize(name) }))
  const slots = titles.map((title) => {
    const text = normalize(title)
    if (text.length < 2 || text.endsWith('碎片')) return null
    const exact = entries.find((entry) => entry.name === text)
    if (exact) return exact.id
    const matches = new Set(
      entries.filter((entry) => oneCharacterOff(text, entry.name)).map((entry) => entry.id)
    )
    return matches.size === 1 ? [...matches][0] : null
  })
  const recognized = slots.filter((id) => id !== null)
  if (slots.length !== 3 || recognized.length < 2 || new Set(recognized).size !== recognized.length)
    return []
  return slots
}
