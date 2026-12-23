import { existsSync, readFileSync } from "node:fs"
import { basename, dirname, extname, join } from "node:path"
import { parse } from "yaml"

import { formatValue, parseCsv } from "../study/format.ts"
import { splitText } from "../study/text.ts"
import { blocks, escapeText, inline, str, table, type Markers } from "./markdown.ts"

// Builds a Typst document from the export index of a paper (`paperflow paper export <paper> --json`) and the files it names.
// Paperflow records and checks; it never typesets. This is the external tool its index is written for: it reads the study and the paper and changes neither.

/** The export index, as `paperflow paper export` writes it. Paths are relative to the paper root. */
export interface PaperIndex {
  paper: { name: string; title?: string; language?: string; venue?: string; snapshot: string }
  sections: {
    id: string
    title: string
    kind: string
    answers: string[]
    /** An own text lists in `blocks` the products it shows after the text; a report section's blocks are read from its record. */
    content:
      | { type: "own"; file: string; anchor: string; blocks?: { product: string; as: string; chart?: string }[] }
      | { type: "report"; ref: string; record: string; texts: { file: string; anchor: string }[] }
    overrides?: string
    products: { ref: string; as?: string; record: string; files: { role: string; path: string; sha256: string }[] }[]
    sources: { ref: string; record: string }[]
  }[]
  appendix: {
    datasets: { ref: string; record: string; manifest: string }[]
    rules: { ref: string; record: string }[]
    verdicts: { ref: string; status: string; record: string }[]
  }
}

export interface TypesetOptions {
  /** A citation style Typst knows (`ieee`, `apa`, `chicago-author-date`, ...) or the file name of a CSL style copied next to the document. Default `ieee`. */
  style?: string
  /** Authors for the title block. The paper records none. */
  authors?: string[]
  /** The most rows a data table shows before it is cut. Default 40. */
  maxRows?: number
  /** Leave out the appendix of verdicts, data tables, datasets and rules. */
  noAppendix?: boolean
}

export interface Typeset {
  /** `paper.typ`. */
  typ: string
  /** `references.bib`, BibTeX from the CSL of each source. Empty when the paper cites nothing. */
  bib: string
  /** Files the document includes, as `{ from: absolute path, to: path relative to the output folder }`. */
  assets: { from: string; to: string }[]
  /** What could not be typeset as written, for the author to look at. */
  notes: string[]
}

interface Column {
  name: string
  label?: string
  type?: string
  unit?: string
  format?: string
}

interface Product {
  id?: string
  title?: string
  key?: string[]
  columns?: Column[]
  outputs?: { role: string; path: string }[]
  charts?: { id: string; title?: string; alt?: string }[]
  limits?: { text: string; severity?: string }[]
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const IMAGE = new Set([".png", ".jpg", ".jpeg", ".gif", ".svg"])

/** `PS-2.1` as numbers, `[2, 1]`, for the order of the outline. */
const parts = (id: string) => id.replace(/^\D+/, "").split(".").map(Number)
function byOutline(a: string, b: string): number {
  const x = parts(a)
  const y = parts(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1)
  return 0
}

/** The label of a section heading, `<ps-2-1>`. */
const sectionLabel = (id: string) => `<${id.toLowerCase().replace(/[^a-z0-9]+/g, "-")}>`

export function typesetPaper(paperDir: string, index: PaperIndex, options: TypesetOptions = {}): Typeset {
  const notes: string[] = []
  const assets: Typeset["assets"] = []
  const maxRows = options.maxRows ?? 40
  const file = (path: string) => join(paperDir, path)
  const readText = (path: string) => (existsSync(file(path)) ? readFileSync(file(path), "utf8") : undefined)
  const readYaml = <T>(path: string): T | undefined => {
    const text = readText(path)
    return text === undefined ? undefined : (parse(text) as T)
  }

  // Every product and source the paper uses, by `alias:ID`.
  const products = new Map<string, { record: string; data?: Product }>()
  const sources = new Map<string, string>()
  for (const s of index.sections) {
    for (const p of s.products) products.set(p.ref, { record: p.record })
    for (const r of s.sources) sources.set(r.ref, r.record)
  }
  const product = (ref: string): Product | undefined => {
    const entry = products.get(ref)
    if (!entry) return undefined
    if (!entry.data) {
      const text = readText(entry.record)
      entry.data = text === undefined ? {} : (JSON.parse(text) as Product)
    }
    return entry.data
  }
  const tables = new Map<string, { header: string[]; rows: Record<string, string>[]; byKey: Map<string, Record<string, string>> } | undefined>()
  const data = (ref: string) => {
    if (!tables.has(ref)) {
      const p = product(ref)
      const output = p?.outputs?.find((o) => o.role === "data")
      const csv = output ? readText(join(dirname(products.get(ref)!.record), output.path)) : undefined
      const parsed = csv === undefined ? undefined : parseCsv(csv)
      tables.set(ref, parsed && { ...parsed, byKey: new Map(parsed.rows.map((r) => [(p?.key ?? []).map((k) => r[k] ?? "").join("|"), r])) })
    }
    return tables.get(ref)
  }

  /** The markers of one text. A report writes `P-001`, a paper `assoc:P-001`: an ID without an alias belongs to the study of the report. */
  const markers = (alias?: string): Markers => {
    const qualify = (id: string) => (id.includes(":") || !alias ? id : `${alias}:${id}`)
    return {
      cell(ref) {
        const [, id = "", key = "", column = ""] = /^([^#]+)#([^@]*)@(.+)$/.exec(ref) ?? []
        const full = qualify(id)
        const recorded = data(full)?.byKey.get(key)?.[column]
        if (recorded === undefined || recorded === "") {
          notes.push(`{{cell:${ref}}} has no recorded value; it is printed as "?".`)
          return "?"
        }
        return formatValue(
          recorded,
          product(full)?.columns?.find((c) => c.name === column),
          { unit: false },
        )
      },
      cite(ref) {
        const full = qualify(ref)
        if (!sources.has(full)) {
          notes.push(`{{cite:${ref}}} names a source the export index does not list; it is printed as text.`)
          return `\\[${escapeText(full)}\\]`
        }
        cited.add(full)
        return `#cite(label(${str(full)}))`
      },
    }
  }
  const cited = new Set<string>()

  /** A product's data table as a figure, cut after `limit` rows. */
  const tabled = new Set<string>()
  const dataFigure = (ref: string, limit = maxRows): string => {
    const p = product(ref)
    const t = data(ref)
    tabled.add(ref)
    if (!p || !t) {
      notes.push(`${ref} has no data table to show.`)
      return `#emph[${escapeText(ref)} has no data table.]`
    }
    const names = t.header
    const columns = names.map((n) => p.columns?.find((c) => c.name === n) ?? { name: n })
    // The unit goes in the header once, as print tables do, not after every value; a percentage shows its sign in each cell.
    const rows = t.rows.slice(0, limit).map((r) => names.map((n, k) => formatValue(r[n] ?? "", columns[k], { unit: false })))
    const header = columns.map((c) => `${c.label ?? c.name}${c.unit && !c.format?.includes("%") ? ` (${c.unit})` : ""}`)
    const align = columns.map((c) => (c.type === "int" || c.type === "float" ? "right" : "left"))
    const cut = t.rows.length > limit ? ` (first ${limit} of ${t.rows.length} rows)` : ""
    const body = table(header, rows, escapeText, align)
    // A wide table gets smaller text so that its columns fit the text width.
    const size = columns.length > 8 ? "7pt" : columns.length > 5 ? "8pt" : "9pt"
    return `#figure(\n  {\n    show table: set text(size: ${size})\n    ${body.slice(1)}\n  },\n  kind: table,\n  caption: [${escapeText(`${p.title ?? ref}${cut}`)}],\n)`
  }

  /**
   * A product's drawn chart or image as a figure, or its data table when it has none.
   * A placement that names a chart takes the output file named after it (`<chart-id>.svg`); without a name, or when the product has a single drawn output, that one is taken.
   */
  const imageFigure = (ref: string, chart?: string): string => {
    const p = product(ref)
    const drawn = (p?.outputs ?? []).filter((o) => (o.role === "chart" || o.role === "image") && IMAGE.has(extname(o.path).toLowerCase()))
    const named = chart ? drawn.find((o) => basename(o.path, extname(o.path)) === chart) : undefined
    const output = named ?? (!chart || drawn.length === 1 ? drawn[0] : undefined)
    if (!p || !output) {
      notes.push(
        drawn.length > 0
          ? `${ref} has no drawn output named ${chart}.svg (or .png) for the chart ${chart}, so its data table stands in.`
          : (p?.charts ?? []).length > 0
            ? `${ref} declares ${chart ? `the chart ${chart}` : "charts"} but has no drawn chart output, so its data table stands in. Draw it (matplotlib) and record it as a chart output of the product.`
            : `${ref} is placed as a chart or image but has neither; its data table stands in.`,
      )
      return dataFigure(ref)
    }
    const from = join(paperDir, dirname(products.get(ref)!.record), output.path)
    const to = `figures/${ref.replace(/[^A-Za-z0-9-]+/g, "-")}-${basename(output.path)}`
    if (!assets.some((a) => a.to === to)) assets.push({ from, to })
    const alt = p.charts?.find((c) => c.id === chart)?.alt ?? p.charts?.[0]?.alt
    return `#figure(\n  image(${str(to)}, width: 85%${alt ? `, alt: ${str(alt)}` : ""}),\n  caption: [${escapeText(p.charts?.find((c) => c.id === chart)?.title ?? p.title ?? ref)}],\n)`
  }

  // --- The sections ---------------------------------------------------------------------------------------------------------------------
  const body: string[] = []
  /** A product placed in a section: a chart or image as a figure, anything else as its data table. Shared by the blocks of a report section and of an own text. */
  const place = (id: string, ref: string, block: { as?: string; chart?: string }) => {
    if (!products.has(ref)) notes.push(`${id}: ${ref} is not in the export index.`)
    else body.push(block.as === "chart" || block.as === "image" ? imageFigure(ref, block.chart) : dataFigure(ref))
  }
  const sections = [...index.sections].sort((a, b) => byOutline(a.id, b.id))
  // An abstract is not a numbered section: it goes under the title block, as one paragraph block.
  const abstract: string[] = []
  for (const s of sections) {
    const depth = parts(s.id).length
    const isAbstract = s.kind === "abstract" && depth === 1
    const sectionNotes: string[] = []
    if (isAbstract) {
      const text = s.content.type === "own" ? readText(s.content.file) : undefined
      const own = text === undefined || s.content.type !== "own" ? undefined : splitText(text).get(s.content.anchor.toLowerCase())
      if (own === undefined || own === "") notes.push(`${s.id} is an abstract without own text; only an abstract with its own text is set under the title.`)
      else abstract.push(blocks(own, markers(), sectionNotes, { headingBase: 6 }))
      for (const n of new Set(sectionNotes)) notes.push(`${s.id}: ${n}`)
      continue
    }
    body.push(`#heading(level: ${depth})[${escapeText(s.title)}] ${sectionLabel(s.id)}`)
    if (s.content.type === "own") {
      const text = readText(s.content.file)
      const own = text === undefined ? undefined : splitText(text).get(s.content.anchor.toLowerCase())
      if (own === undefined || own === "") notes.push(`${s.id} has no text at ${s.content.file}#${s.content.anchor}.`)
      else body.push(blocks(own, markers(), sectionNotes, { headingBase: depth + 1 }))
      for (const block of s.content.blocks ?? []) place(s.id, block.product, block)
    } else {
      const colon = s.content.ref.indexOf(":")
      const alias = s.content.ref.slice(0, colon)
      const id = s.content.ref.slice(colon + 1)
      const report = readYaml<{ sections?: { id: string; opening?: string; blocks?: { text?: string; product?: string; as?: string; chart?: string }[] }[] }>(s.content.record)
      const section = report?.sections?.find((x) => x.id === id)
      if (!section) notes.push(`${s.id} takes ${s.content.ref}, which ${s.content.record} does not have.`)
      if (section?.opening) body.push(`#strong[${inline(section.opening, markers(alias), sectionNotes)}]`)
      for (const block of section?.blocks ?? []) {
        if (block.text) {
          const [path = "", anchor = ""] = block.text.split("#")
          const text = readText(join(dirname(s.content.record), path))
          const part = text === undefined ? undefined : splitText(text).get(anchor.toLowerCase())
          if (part === undefined) notes.push(`${s.id}: the report text ${block.text} was not found.`)
          else body.push(blocks(part, markers(alias), sectionNotes, { headingBase: depth + 1 }))
        } else if (block.product) place(s.id, `${alias}:${block.product}`, block)
      }
    }
    for (const n of new Set(sectionNotes)) notes.push(`${s.id}: ${n}`)
  }

  // --- References -----------------------------------------------------------------------------------------------------------------------
  const style = options.style ?? "ieee"
  const entries = [...sources.keys()].filter((ref) => cited.has(ref)).sort(cmp)
  for (const ref of [...sources.keys()].filter((r) => !cited.has(r)).sort(cmp)) notes.push(`${ref} is listed by the paper but never cited in the text, so it is not in the references.`)
  const bib = entries.map((ref) => bibtex(ref, readYaml<SourceRecord>(sources.get(ref)!) ?? {})).join("\n")
  if (entries.length > 0) body.push(`#bibliography("references.bib", title: [References], style: ${str(style)})`)

  // --- Appendix -------------------------------------------------------------------------------------------------------------------------
  // The appendix prints the data tables the body has not shown already.
  if (!options.noAppendix) body.push(appendix(index, readYaml, dataFigure, [...products.keys()].filter((ref) => !tabled.has(ref)).sort(cmp)))

  const title = index.paper.title ?? index.paper.name
  const head = [
    `// Typeset by the Paperflow viewer from the export index of ${index.paper.name}, snapshot ${index.paper.snapshot}.`,
    "// Every number is read from the products of the study; edit the paper and the study, not this file, and typeset again.",
    `#set document(title: ${str(title)}${options.authors?.length ? `, author: (${options.authors.map(str).join(", ")},)` : ""})`,
    `#set page(paper: "a4", margin: (x: 2.5cm, y: 2.5cm), numbering: "1")`,
    `#set text(size: 11pt${index.paper.language ? `, lang: ${str(index.paper.language.slice(0, 2).toLowerCase())}` : ""})`,
    "#set par(justify: true)",
    `#set heading(numbering: "1.1")`,
    "#show heading: set block(above: 1.4em, below: 0.8em)",
    "#show figure.where(kind: table): set figure.caption(position: top)",
    "#set table(align: left, inset: (x: 5pt, y: 3pt))",
    "#show table: set text(size: 9pt, hyphenate: true)",
    "#show table: set par(justify: false)",
    "#show link: underline",
    "",
    "#align(center)[",
    `  #text(size: 17pt, weight: "bold")[${escapeText(title)}]`,
    ...(options.authors?.length ? ["", `  ${options.authors.map(escapeText).join(", ")}`] : []),
    "",
    `  #text(size: 9pt, fill: luma(90))[${escapeText([index.paper.venue, `Snapshot ${index.paper.snapshot}`].filter(Boolean).join(" · "))}]`,
    "]",
    "#v(1em)",
    ...(abstract.length > 0 ? ["#pad(x: 1.2cm)[", "  #set text(size: 10pt)", `  #align(center)[#text(weight: "bold")[Abstract]]`, `  ${abstract.join("\n\n")}`, "]", "#v(0.8em)"] : []),
    "",
  ]
  return { typ: `${[...head, body.join("\n\n")].join("\n")}\n`, bib, assets, notes: [...new Set(notes)] }
}

function appendix(index: PaperIndex, readYaml: <T>(path: string) => T | undefined, dataFigure: (ref: string, limit?: number) => string, products: string[]): string {
  const out = ["#pagebreak(weak: true)", `#set heading(numbering: "A.1")`, "#counter(heading).update(0)", "= Appendix: the records behind the paper <appendix>"]
  if (index.appendix.verdicts.length > 0) {
    const rows = index.appendix.verdicts.map((v) => [v.ref, readYaml<{ title?: string }>(v.record)?.title ?? "", v.status])
    out.push(
      "== Hypotheses and verdicts",
      `#figure(\n${table(["Hypothesis", "Title", "Verdict"], rows).slice(1)},\n  kind: table,\n  caption: [The verdict recorded for each hypothesis the paper uses.],\n)`,
    )
  }
  if (products.length > 0) out.push("== Data tables", ...products.map((ref) => dataFigure(ref, 30)))
  const records = [
    ...index.appendix.datasets.map((d) => [d.ref, readYaml<{ title?: string }>(d.record)?.title ?? ""]),
    ...index.appendix.rules.map((r) => {
      const rule = readYaml<{ name?: string; version?: number; description?: string }>(r.record)
      return [r.ref, `Decision rule ${rule?.name ?? ""}${rule?.version !== undefined ? `, version ${rule.version}` : ""}`]
    }),
  ]
  if (records.length > 0)
    out.push("== Datasets and rules", `#figure(\n${table(["Record", "Title"], records).slice(1)},\n  kind: table,\n  caption: [The datasets and decision rules the results were derived with.],\n)`)
  return out.join("\n\n")
}

// --- BibTeX ---------------------------------------------------------------------------------------------------------------------------------

interface CslName {
  family?: string
  given?: string
  literal?: string
}

interface SourceRecord {
  url?: string
  URL?: string
  accessed?: string
  csl?: {
    type?: string
    title?: string
    "container-title"?: string
    author?: CslName[]
    editor?: CslName[]
    issued?: { "date-parts"?: (number | string)[][]; literal?: string }
    publisher?: string
    volume?: string | number
    issue?: string | number
    page?: string
    DOI?: string
    URL?: string
  }
}

const BIB_TYPE: Record<string, string> = {
  webpage: "online",
  "post-weblog": "online",
  "article-journal": "article",
  article: "article",
  "article-magazine": "article",
  "article-newspaper": "article",
  book: "book",
  chapter: "incollection",
  "paper-conference": "inproceedings",
  report: "report",
  thesis: "thesis",
  dataset: "dataset",
  software: "software",
}

/** Text for a BibTeX value, with the characters that would end or change it removed. */
const clean = (text: string) =>
  text
    .replace(/[{}\\]/g, "")
    .replace(/\s+/g, " ")
    .trim()
/** `Family, Given`; a literal name (an organisation) in braces, so that BibTeX does not split it. */
const name = (n: CslName) =>
  n.literal
    ? `{${clean(n.literal)}}`
    : [n.family, n.given]
        .filter(Boolean)
        .map((x) => clean(x!))
        .join(", ")

/** One BibTeX entry from the CSL of a source, keyed by its `alias:ID`. */
export function bibtex(key: string, source: SourceRecord): string {
  const csl = source.csl ?? {}
  const type = BIB_TYPE[csl.type ?? ""] ?? "misc"
  const date = csl.issued?.["date-parts"]?.[0]
  const fields: [string, string | number | undefined][] = [
    ["author", csl.author?.length ? `{${csl.author.map(name).join(" and ")}}` : undefined],
    ["editor", csl.editor?.length ? `{${csl.editor.map(name).join(" and ")}}` : undefined],
    ["title", csl.title],
    [type === "article" ? "journaltitle" : type === "inproceedings" || type === "incollection" ? "booktitle" : "organization", csl["container-title"]],
    ["date", date ? date.map((d, i) => (i === 0 ? String(d) : String(d).padStart(2, "0"))).join("-") : csl.issued?.literal],
    ["publisher", csl.publisher],
    ["volume", csl.volume],
    ["number", csl.issue],
    ["pages", csl.page],
    ["doi", csl.DOI],
    ["url", csl.URL ?? source.URL ?? source.url],
    ["urldate", source.accessed !== undefined ? String(source.accessed) : undefined],
  ]
  const lines = fields
    .filter((f): f is [string, string | number] => f[1] !== undefined && String(f[1]).trim() !== "")
    .map(([k, v]) => `  ${k} = ${k === "author" || k === "editor" ? v : `{${clean(String(v))}}`},`)
  return `@${type}{${key.replace(/[\s,{}]/g, "")},\n${lines.join("\n")}\n}\n`
}
