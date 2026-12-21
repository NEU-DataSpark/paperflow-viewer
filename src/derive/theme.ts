// The theme hue of a record: a fixed number in 0 to 359 that depends only on its ID, so a hypothesis keeps its colour across studies, reloads and renames of its title.
// Pure and free of the study, so the same ID always gives the same hue.

/** A 32-bit string hash (FNV-1a) with a final mix, so IDs that differ in one digit (`H-001`, `H-002`) land far apart. */
function hash32(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}

/** The hue angle, in degrees, of the theme colour of an ID. */
export function themeHue(id: string): number {
  return hash32(id) % 360
}
