// Turns the Markdown a study or a paper writes into Typst markup. Only the subset Paperflow texts use: paragraphs, headings, lists, quotes, code,
// pipe tables, emphasis, code spans and links, with the Paperflow markers resolved by the caller. Anything else is kept as text and reported.

/** What the converter asks of the caller: the text a marker stands for, as Typst markup. */
export interface Markers {
  /** `{{cell:alias:P-001#key@column}}`: the value shown, already formatted. Escaped by the converter. */
  cell(ref: string): string
  /** `{{cite:alias:S-001}}`: Typst markup for the citation, such as `#cite(label("assoc:S-001"))`. Not escaped. */
  cite(ref: string): string
}

/** Characters with a meaning in Typst markup. Each is written with a backslash, which Typst reads as the character itself. */
const SPECIAL = /[\\#$*_@<>[\]`~=\-+/]/g

/** Text as Typst markup that shows exactly this text. */
export const escapeText = (text: string): string => text.replace(SPECIAL, (c) => `\\${c}`)

/** A Typst string literal. */
export const str = (text: string): string => `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`

/** Typst raw text: as many backticks as needed so that none inside the code ends it. */
function raw(code: string, block = false, lang = ""): string {
  const longest = Math.max(0, ...[...code.matchAll(/`+/g)].map((m) => m[0].length))
  const fence = "`".repeat(Math.max(block ? 3 : 1, longest + 1))
  if (block) return `${fence}${lang}\n${code}\n${fence}`
  // A code span with a backtick in it, or at its ends, is clearer as a string than as a longer fence.
  return fence.length > 1 || code.startsWith("`") || code.endsWith("`") ? `#raw(${str(code)})` : `${fence}${code}${fence}`
}

// The same shapes Paperflow reads: the row key and the column of a cell may hold spaces.
const MARKER = /\{\{cite:([^}\s]+)\}\}|\{\{cell:([^#}\s]+#[^@}]*@[^}]+)\}\}|\{\{literal:\s*([^}]*)\}\}/g

/** Inline Markdown as Typst: escapes the text, keeps strong, emphasis, code spans and links, and resolves the markers. */
export function inline(text: string, markers: Markers, notes: string[] = []): string {
  let out = ""
  let i = 0
  let strong = false
  let emph = false
  while (i < text.length) {
    const rest = text.slice(i)
    const marker = /^\{\{(cite|cell|literal):/.test(rest) ? new RegExp(MARKER.source).exec(rest) : null
    if (marker && marker.index === 0) {
      const [whole, cite, cell, literal] = marker
      out += cite !== undefined ? markers.cite(cite) : cell !== undefined ? escapeText(markers.cell(cell)) : escapeText((literal ?? "").trim())
      i += whole.length
      continue
    }
    const unread = /^\{\{(?:cite|cell|literal):[^{}]*\}{0,2}/.exec(rest)
    if (unread) notes.push(`\`${unread[0]}\` is not a marker that can be read; it is printed as written.`)
    const code = /^(`+)([\s\S]*?[^`])\1(?!`)/.exec(rest)
    if (code) {
      const body = code[2]!
      out += raw(body.length > 1 && body.startsWith(" ") && body.endsWith(" ") ? body.slice(1, -1) : body)
      i += code[0].length
      continue
    }
    const link = /^\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/.exec(rest)
    if (link) {
      out += `#link(${str(link[2]!)})[${inline(link[1]!, markers, notes)}]`
      i += link[0].length
      continue
    }
    const image = /^!\[([^\]]*)\]\(([^)\s]+)\)/.exec(rest)
    if (image) {
      notes.push(`An image in the text (${image[2]}) is shown as its alt text; place figures from products instead.`)
      out += escapeText(image[1]!)
      i += image[0].length
      continue
    }
    if (rest.startsWith("**") || rest.startsWith("__")) {
      strong = !strong
      out += "#strong["
      if (!strong) out = closeLast(out, "#strong[")
      i += 2
      continue
    }
    const c = text[i]!
    if ((c === "*" || c === "_") && (emph || /\S/.test(text[i + 1] ?? "")) && !(c === "_" && /\w/.test(text[i - 1] ?? "") && /\w/.test(text[i + 1] ?? ""))) {
      emph = !emph
      out += "#emph["
      if (!emph) out = closeLast(out, "#emph[")
      i += 1
      continue
    }
    if (c === "$") notes.push("A `$` in the text is printed as a dollar sign; Typst math is not converted.")
    if (c === "\\" && /[\\`*_{}[\]()#+\-.!|<>~$]/.test(text[i + 1] ?? "")) {
      out += escapeText(text[i + 1]!)
      i += 2
      continue
    }
    out += escapeText(c)
    i += 1
  }
  // An unclosed `**` or `*` was a literal star: put it back.
  if (strong) out = reopen(out, "#strong[", "\\*\\*")
  if (emph) out = reopen(out, "#emph[", "\\*")
  return out
}

/** Turns the `#tag[` just added into `]`: the second delimiter of a pair closes the first. */
const closeLast = (out: string, tag: string) => `${out.slice(0, -tag.length)}]`

/** Puts back the last opening `#tag[` that was never closed as the literal it was. */
function reopen(out: string, tag: string, literal: string): string {
  const at = out.lastIndexOf(tag)
  return at < 0 ? out : `${out.slice(0, at)}${literal}${out.slice(at + tag.length)}`
}

export interface BlockOptions {
  /** The level a `###` heading of the text gets (`##` marks where a section starts, so it and `#` get the same level). Deeper headings go one level further each. */
  headingBase?: number
}

/** Block Markdown as Typst markup. */
export function blocks(markdown: string, markers: Markers, notes: string[] = [], options: BlockOptions = {}): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n")
  const out: string[] = []
  let i = 0
  const base = options.headingBase ?? 2
  const para = (text: string) => inline(text.replace(/\s*\n\s*/g, " ").trim(), markers, notes)
  while (i < lines.length) {
    const line = lines[i]!
    if (line.trim() === "") {
      i++
      continue
    }
    const fence = /^(\s*)(`{3,}|~{3,})\s*([\w+-]*)/.exec(line)
    if (fence) {
      const body: string[] = []
      i++
      while (i < lines.length && !lines[i]!.trim().startsWith(fence[2]!)) body.push(lines[i++]!)
      i++
      out.push(raw(body.join("\n"), true, fence[3] ?? ""))
      continue
    }
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (heading) {
      const level = Math.min(6, base + Math.max(0, heading[1]!.length - 3))
      out.push(`#heading(level: ${level}, numbering: none, outlined: false)[${inline(heading[2]!.replace(/\s*\{#[^}]*\}$/, ""), markers, notes)}]`)
      i++
      continue
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push("#line(length: 100%, stroke: 0.4pt)")
      i++
      continue
    }
    if (/^\s*>/.test(line)) {
      const body: string[] = []
      while (i < lines.length && /^\s*>/.test(lines[i]!)) body.push(lines[i++]!.replace(/^\s*>\s?/, ""))
      out.push(`#quote(block: true)[\n${blocks(body.join("\n"), markers, notes, options)}\n]`)
      continue
    }
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1] ?? "")) {
      const rows: string[][] = []
      const split = (l: string) =>
        l
          .trim()
          .replace(/^\||\|$/g, "")
          .split(/(?<!\\)\|(?![^{}]*\}\})/) // a `|` inside a marker is part of a row key, not a column break
          .map((c) => c.trim().replace(/\\\|/g, "|"))
      rows.push(split(line))
      i += 2
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]!)) rows.push(split(lines[i++]!))
      out.push(table(rows[0]!, rows.slice(1), (c) => inline(c, markers, notes)))
      continue
    }
    const item = /^(\s*)([-*+]|\d+[.)])\s+/
    if (item.test(line)) {
      const items: { indent: number; ordered: boolean; text: string }[] = []
      while (i < lines.length) {
        const l = lines[i]!
        const m = item.exec(l)
        if (m) items.push({ indent: m[1]!.length, ordered: /\d/.test(m[2]!), text: l.slice(m[0].length) })
        else if (l.trim() !== "" && /^\s+/.test(l) && items.length > 0) items.at(-1)!.text += ` ${l.trim()}`
        else if (l.trim() === "" && item.test(lines[i + 1] ?? "")) {
          i++
          continue
        } else break
        i++
      }
      const indents = [...new Set(items.map((it) => it.indent))].sort((a, b) => a - b)
      out.push(items.map((it) => `${"  ".repeat(indents.indexOf(it.indent))}${it.ordered ? "+" : "-"} ${para(it.text)}`).join("\n"))
      continue
    }
    const body: string[] = []
    while (i < lines.length && lines[i]!.trim() !== "" && !/^(#{1,6}\s|\s*>|\s*([-*+]|\d+[.)])\s+|\s*(`{3,}|~{3,}))/.test(lines[i]!)) body.push(lines[i++]!)
    if (body.length === 0) body.push(lines[i++]!)
    out.push(para(body.join("\n")))
  }
  return out.join("\n\n")
}

/**
 * A Typst table with a header row. Each cell is turned into markup by `markup`, which escapes plain text.
 * With `align`, a right-aligned (number) column takes one share of the width and a text column one and a half; without it, columns take the width of their content.
 */
export function table(header: string[], rows: string[][], markup: (text: string) => string = escapeText, align?: ("left" | "right")[]): string {
  const width = Math.max(header.length, ...rows.map((r) => r.length))
  const cells = (row: string[]) => Array.from({ length: width }, (_, k) => `[${markup(row[k] ?? "")}]`).join(", ")
  const alignment = align ? `\n  align: (${Array.from({ length: width }, (_, k) => align[k] ?? "left").join(", ")}),` : ""
  // Rules above and below the header and at the end only, as journals print tables. Columns take the width of their content.
  const columns = `(${Array(width).fill("auto").join(", ")})`
  return `#table(\n  columns: ${columns},${alignment}\n  stroke: none,\n  table.hline(stroke: 0.8pt),\n  table.header(${cells(header)}),\n  table.hline(stroke: 0.4pt),\n${rows.map((r) => `  ${cells(r)},`).join("\n")}\n  table.hline(stroke: 0.8pt),\n)`
}
