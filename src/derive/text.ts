// Text measuring for drawings. Width is estimated, not measured, so the same study always gives the same bytes: a Latin character is 6.6 px and a CJK character is 12 px.
// Kept in tenths of a pixel so sums are exact.

const LATIN = 66
const WIDE = 120

function isWide(char: string): boolean {
  const c = char.codePointAt(0) ?? 0
  return (c >= 0x2e80 && c <= 0x9fff) || (c >= 0xac00 && c <= 0xd7af) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) || c >= 0x20000
}

/** Estimated width of a text in tenths of a pixel. */
export function textWidth(text: string): number {
  let total = 0
  for (const char of text) total += isWide(char) ? WIDE : LATIN
  return total
}

/**
 * Wraps a text at word boundaries into lines no wider than `width` pixels. A word wider than a line is broken between characters.
 * When the text needs more than `maxLines` lines, the last line ends with an ellipsis (shortened until it fits).
 */
export function wrapText(text: string, width: number, maxLines = Infinity): string[] {
  const limit = width * 10
  const lines: string[] = []
  let current = ""
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    const candidate = current === "" ? word : `${current} ${word}`
    if (textWidth(candidate) <= limit) {
      current = candidate
      continue
    }
    if (current !== "") lines.push(current)
    let rest = Array.from(word)
    while (textWidth(rest.join("")) > limit && rest.length > 1) {
      let take = 1
      while (take < rest.length - 1 && textWidth(rest.slice(0, take + 1).join("")) <= limit) take++
      lines.push(rest.slice(0, take).join(""))
      rest = rest.slice(take)
    }
    current = rest.join("")
  }
  if (current !== "") lines.push(current)
  if (lines.length <= maxLines) return lines

  const kept = lines.slice(0, maxLines)
  let last = Array.from(kept[maxLines - 1] ?? "")
  while (last.length > 0 && textWidth(`${last.join("")}…`) > limit) last = last.slice(0, -1)
  kept[maxLines - 1] = `${last.join("").trimEnd()}…`
  return kept
}

/** Numbers in a drawing are written with at most two decimals and no trailing zeros. */
export const num = (n: number): string => String(Math.round(n * 100) / 100)
