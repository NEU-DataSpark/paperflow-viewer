// The block renderer. A study page is Markdown with a little HTML (src/study/pages.ts); this turns it into typed blocks before the Markdown is rendered.
// It only arranges what the page already says: it reads no study and computes nothing. `public/blocks.js` makes the blocks interactive.
//
//   - Every `##` section is wrapped in `div.pf-sec` (Sätteri drops a raw `section`), with a width hint, so a wide screen can set short sections side by side.
//   - A heading that ends in `{#id}` gives its wrapper that `id`, so a link can name the section (`report/#r-1`) while the heading keeps its full title.
//   - Entities (`a.pf-ent`) and grids (`.pf-grid`) are written by `pages.ts` where the page is built; this file only sizes the sections around them.
//
// Pure string functions with no dependencies, so they run in the content loader and in the tests. (Astro 7 renders Markdown with Sätteri, which has no rehype plugins.)

export type Span = "full" | "4" | "5" | "6" | "7" | "8"
export type Weight = "narrow" | "table" | "wide"

/** `Decision rule` becomes `decision-rule`. */
export const slugOf = (text: string): string =>
  text
    .replace(/<[^>]*>/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")

/** A heading that ends in `{#r-1}`: the text before it and the anchor. */
const ANCHOR = /\s*\{#([A-Za-z0-9_-]+)\}\s*$/

/** What a section needs from the page: room for a drawing or code, or room for a table, or only a column of text. */
export function weightOf(markdown: string): Weight {
  if (/<svg|<figure|<img|<iframe|<pre|class="pf-(?:tests|graph|charts|caveats)[" ]|^(?:```|~~~)/m.test(markdown)) return "wide"
  // A table with many columns needs the whole width, like a drawing does.
  const row = /^\|.*\|\s*$/m.exec(markdown)?.[0]
  if (row && row.split("|").length - 2 >= 4) return "wide"
  if (/<table|pf-tablewrap|^\|.*\|\s*$/m.test(markdown)) return "table"
  return "narrow"
}

/**
 * Widths of the sections, in twelfths, for a container wide enough to set two side by side.
 * A short section pairs with the one after it, so the order of the page does not change; a section with a drawing stays alone.
 */
export function spans(weights: readonly Weight[]): Span[] {
  const out: Span[] = weights.map(() => "full")
  for (let i = 0; i + 1 < weights.length;) {
    const a = weights[i]!
    const b = weights[i + 1]!
    if (a === "wide" || b === "wide" || (a === "table" && b === "table")) {
      i += 1
      continue
    }
    if (a === "narrow" && b === "narrow") [out[i], out[i + 1]] = ["6", "6"]
    else if (a === "narrow") [out[i], out[i + 1]] = ["5", "7"]
    else [out[i], out[i + 1]] = ["8", "4"]
    i += 2
  }
  return out
}

/** Cuts the page at its `##` headings, outside code fences. Whatever comes before the first one stays where it is. With `stack`, every section takes the full width, one under the other. */
export function renderBlocks(body: string, options: { stack?: boolean } = {}): string {
  const lines = body.split("\n")
  const starts: number[] = []
  let fence: string | undefined
  lines.forEach((line, i) => {
    const mark = /^(```|~~~)/.exec(line)?.[1]
    if (mark) fence = fence === undefined ? mark : fence === mark ? undefined : fence
    else if (fence === undefined && /^## \S/.test(line)) starts.push(i)
  })
  if (starts.length === 0) return body

  const raw = starts.map((start, n) =>
    lines
      .slice(start, starts[n + 1] ?? lines.length)
      .join("\n")
      .trimEnd(),
  )
  // A heading with nothing under it (the next heading follows at once) stays with the section below it.
  const groups: string[] = []
  raw.forEach((group, i) => {
    const empty = !group.includes("\n") && i + 1 < raw.length
    if (empty) raw[i + 1] = `${group}\n\n${raw[i + 1]}`
    else groups.push(group)
  })
  const weights = groups.map((g) => weightOf(g.slice(g.indexOf("\n") + 1)))
  const widths = options.stack ? weights.map((): Span => "full") : spans(weights)
  const made = groups.map((group, i) => {
    // The anchors leave the headings (the first one names the section); a heading merged in from above keeps the section it opens.
    let id: string | undefined
    const g = group
      .split("\n")
      .map((line) => {
        const anchor = /^## \S/.test(line) ? ANCHOR.exec(line) : null
        if (!anchor) return line
        id ??= anchor[1]
        return line.slice(0, anchor.index)
      })
      .join("\n")
    const heading = g.slice(3, g.indexOf("\n") === -1 ? undefined : g.indexOf("\n"))
    return `<div class="pf-sec"${id ? ` id="${id}"` : ""} data-sec="${slugOf(heading)}" data-span="${widths[i]}" data-weight="${weights[i]}">\n\n${g}\n\n</div>`
  })
  return [lines.slice(0, starts[0]).join("\n").trimEnd(), ...made].filter((part) => part !== "").join("\n\n") + "\n"
}
