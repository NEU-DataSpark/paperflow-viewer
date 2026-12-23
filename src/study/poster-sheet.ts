import { existsSync, realpathSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { basename, extname, resolve, sep } from "node:path"

import { parse } from "yaml"

import { chartFigure, productChartData, type ChartData } from "../derive/charts.ts"
import { esc, formatValue, parseCsv } from "./format.ts"
import type { PosterBlock, PosterModel, ProductEnvelope, SourceData } from "./types.ts"

// Draws a poster: one sheet of the recorded size, a header, the panels as columns and a footer, as one piece of HTML that the sheet page prints as it is.
// Numbers are read from product cells, verdicts from `paperflow poster status` and charts from the products; nothing is computed or judged here.

/** Turns the Markdown of a text block into HTML. The site passes Astro's renderer. */
export type Markdown = (markdown: string) => Promise<string>

export interface Sheet {
  html: string
  /** The `@page` size, like `36in 24in`. */
  page: string
  /** Why the sheet is marked as a draft; empty when it can be printed. */
  draft: string[]
}

const UNIT_PX: Record<string, number> = { in: 96, cm: 96 / 2.54, mm: 96 / 25.4 }
const DEFAULT_FORMAT = { width: 36, height: 24, unit: "in" }
const MIME: Record<string, string> = { ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp" }
const TOKEN = /\{\{cite:([^}\s]+)\}\}|\{\{cell:([^#}\s]+)#([^@}]*)@([^}]+)\}\}|\{\{literal:\s*([^}]*)\}\}/g
/** A table on a poster is read from a distance; a long one is cut and says so. */
const MAX_ROWS = 12

interface Product {
  envelope?: ProductEnvelope
  rows: Record<string, string>[]
  header: string[]
  files: { role: string; path: string }[]
}

/** A path as the file system knows it, when it lies in one of the roots of the poster: a record must not make the viewer read anything else. */
function allowed(poster: PosterModel, path: string): string | undefined {
  const full = resolve(poster.dir, path)
  if (!existsSync(full)) return undefined
  const real = realpathSync(full)
  return poster.roots.some((root) => existsSync(root) && real.startsWith(realpathSync(root) + sep)) ? real : undefined
}

async function text(poster: PosterModel, path: string): Promise<string | undefined> {
  const full = allowed(poster, path)
  return full ? readFile(full, "utf8") : undefined
}

async function yaml<T>(poster: PosterModel, path: string): Promise<T | undefined> {
  try {
    const content = await text(poster, path)
    return content === undefined ? undefined : ((parse(content) ?? undefined) as T | undefined)
  } catch {
    return undefined
  }
}

async function dataUri(poster: PosterModel, path: string): Promise<string | undefined> {
  const mime = MIME[extname(path).toLowerCase()]
  const full = mime ? allowed(poster, path) : undefined
  return full ? `data:${mime};base64,${(await readFile(full)).toString("base64")}` : undefined
}

/** The text under the heading whose slug equals `anchor`, up to the next heading of the same or a higher level (as Paperflow reads it). */
export function underHeading(markdown: string, anchor: string): string | undefined {
  let level = 0
  const out: string[] = []
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (level === 0) {
      if (heading && heading[2]!.toLowerCase().replace(/\s+/g, "-") === anchor.toLowerCase()) level = heading[1]!.length
      continue
    }
    if (heading && heading[1]!.length <= level) break
    out.push(line)
  }
  return level === 0 ? undefined : out.join("\n").trim()
}

/** A chart of the study's pages, with a box of its own for the drawing so the sheet can size it. */
const plot = (data: ChartData) => chartFigure(data).replace('<div class="pf-chartjs"', '<div class="pf-plot"><div class="pf-chartjs"').replace("</canvas></div>", "</canvas></div></div>")

/** Characters Markdown would read as markup inside an inserted value. */
const inert = (value: string) => esc(value).replace(/[\\`*_[\]|~]/g, (c) => `&#${c.charCodeAt(0)};`)

class Drawing {
  readonly poster: PosterModel
  readonly cites = new Map<string, number>()
  private readonly products = new Map<string, Promise<Product>>()

  constructor(poster: PosterModel) {
    this.poster = poster
  }

  product(ref: string): Promise<Product> {
    let product = this.products.get(ref)
    if (!product) {
      product = this.readProduct(ref)
      this.products.set(ref, product)
    }
    return product
  }

  private async readProduct(ref: string): Promise<Product> {
    const listed = this.poster.status.products.find((p) => p.ref === ref)
    const envelope = listed ? await yaml<ProductEnvelope>(this.poster, listed.record) : undefined
    const data = listed?.files.find((f) => f.role === "data")
    const csv = data ? await text(this.poster, data.path) : undefined
    const table = csv === undefined ? { header: [], rows: [] } : parseCsv(csv)
    return { envelope, rows: table.rows, header: table.header, files: listed?.files ?? [] }
  }

  /** Replaces the markers of a piece of the poster's words with what they stand for. `raw` is the text between them, already safe. */
  private async markers(raw: string, value: (text: string) => string): Promise<string> {
    let out = ""
    let last = 0
    for (const m of raw.matchAll(TOKEN)) {
      out += raw.slice(last, m.index)
      last = m.index + m[0].length
      const [, cite, ref, key, column, literal] = m
      if (cite !== undefined) {
        if (!this.cites.has(cite)) this.cites.set(cite, this.cites.size + 1)
        out += `<sup class="pf-ref">${this.cites.get(cite)}</sup>`
      } else if (ref !== undefined) {
        const product = await this.product(ref)
        const keys = product.envelope?.key ?? []
        const recorded = product.rows.find((r) => keys.map((k) => r[k] ?? "").join("|") === key)?.[column!] ?? ""
        const info = product.envelope?.columns?.find((c) => c.name === column)
        out += `<span class="pf-num" title="${esc(`${ref}#${key}@${column}`)}">${value(recorded === "" ? "?" : formatValue(recorded, info, { unit: false }))}</span>`
      } else out += value((literal ?? "").trim())
    }
    return out + raw.slice(last)
  }

  /** One line of the poster's words: markers, `**bold**`, and code spans shown as plain text (they keep a name with digits out of the number rule). */
  async inline(words: string): Promise<string> {
    const html = await this.markers(esc(words), esc)
    return html.replace(/`([^`]*)`/g, "$1").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
  }

  /** A text block: HTML written in the text is shown as text, outside code spans, which Markdown escapes itself. */
  async prose(body: string, markdown: Markdown): Promise<string> {
    const safe = body
      .split(/(`[^`]*`)/)
      .map((part, i) => (i % 2 === 1 ? part : part.replace(/</g, "&lt;")))
      .join("")
    const html = await markdown(await this.markers(safe, inert))
    return html.replace(/(href|src)="\s*(javascript|data|vbscript):[^"]*"/gi, '$1="#"')
  }

  private async table(ref: string, product: Product): Promise<string> {
    if (product.header.length === 0) return `<p class="pf-missing">${esc(ref)} has no data table.</p>`
    const columns = product.header.map((name) => product.envelope?.columns?.find((c) => c.name === name) ?? { name })
    const head = columns.map((c) => `<th>${esc(c.label ?? c.name)}${c.unit ? ` <span>(${esc(c.unit)})</span>` : ""}</th>`).join("")
    const rows = product.rows.slice(0, MAX_ROWS).map((r) => `<tr>${columns.map((c) => `<td>${esc(formatValue(r[c.name] ?? "", c, { unit: false }))}</td>`).join("")}</tr>`)
    const rest = product.rows.length - MAX_ROWS
    return `<table><thead><tr>${head}</tr></thead><tbody>${rows.join("")}</tbody></table>${rest > 0 ? `<p class="pf-more">${rest} more rows in the study.</p>` : ""}`
  }

  private async figure(ref: string, as: string, chart?: string): Promise<string> {
    const product = await this.product(ref)
    const declared = product.envelope?.charts ?? []
    if (as === "chart" || as === "image") {
      // `chart` is drawn in the page from the declaration, so its labels are sized for a poster and it can take the room a panel has left. A drawn
      // file is made for a page of a paper; `image` asks for it.
      const specs = declared.filter((c) => chart === undefined || c.id === chart)
      const inPage = as === "chart" && specs.length > 0 && product.envelope?.columns
      if (inPage) return productChartData(specs, product.rows, product.envelope!.columns!, product.envelope!.key).map(plot).join("")
      const drawn = product.files.filter((f) => (f.role === "chart" || f.role === "image") && MIME[extname(f.path).toLowerCase()])
      // The drawn file named after the chart; without a name, or when the product has one chart at most and one drawing, that drawing.
      const named = chart ? drawn.find((f) => basename(f.path, extname(f.path)) === chart) : undefined
      const output = named ?? (!chart || (drawn.length === 1 && declared.length <= 1) ? drawn[0] : undefined)
      const uri = output ? await dataUri(this.poster, output.path) : undefined
      const alt = declared.find((c) => c.id === chart)?.alt ?? declared[0]?.alt ?? product.envelope?.title ?? ref
      if (uri) return `<img class="pf-drawing" src="${uri}" alt="${esc(alt)}">`
      if (chart) return `<p class="pf-missing">${esc(ref)} declares no chart ${esc(chart)}.</p>`
    }
    return this.table(ref, product)
  }

  async block(block: PosterBlock, markdown: Markdown): Promise<string> {
    const heading = block.heading ? `<h3>${await this.inline(block.heading)}</h3>` : ""
    const wrap = (kind: string, body: string) => `<div class="pf-block pf-block-${kind}">${heading}${body}</div>`
    if (block.type === "row") return wrap("row", `<div class="pf-row">${(await this.all(block.blocks, markdown)).join("")}</div>`)
    if (block.type === "text") {
      const file = await text(this.poster, block.file)
      const body = file === undefined ? undefined : underHeading(file, block.anchor)
      const style = ["callout", "banner", "note"].includes(block.style) ? block.style : "plain"
      return wrap("text", `<div class="pf-prose pf-style-${style}">${body === undefined ? `<p class="pf-missing">No text under ${esc(block.anchor)}.</p>` : await this.prose(body, markdown)}</div>`)
    }
    if (block.type === "stats") {
      const items: string[] = []
      for (const s of block.items) items.push(`<div class="pf-stat"><b>${await this.inline(s.value)}</b><span>${await this.inline(s.label)}</span></div>`)
      return wrap("stats", `<div class="pf-stats">${items.join("")}</div>`)
    }
    if (block.type === "hypotheses") {
      const items: string[] = []
      for (const h of block.items) {
        const status = h.status ?? "not found"
        items.push(
          `<li><span class="pf-id">${esc(h.ref.slice(h.ref.indexOf(":") + 1))}</span><span class="pf-label">${await this.inline(h.label)}</span><span class="pf-verdict pf-verdict-${esc(status.replace(/\s+/g, "-"))}">${esc(status)}</span></li>`,
        )
      }
      return wrap("hypotheses", `<ul class="pf-hypotheses">${items.join("")}</ul>`)
    }
    if (block.type === "product") {
      const problem = this.poster.status.notOk.find((p) => p.ref === block.product)
      const flag = problem && !(problem.state === "partial" && this.poster.status.poster.preliminary) ? `<p class="pf-flag">${esc(block.product)} ${esc(problem.message)}</p>` : ""
      return wrap("product", `${flag}${await this.figure(block.product, block.as, block.chart)}`)
    }
    const uri = await dataUri(this.poster, block.path)
    return wrap("asset", uri ? `<img class="pf-drawing" src="${uri}" alt="${esc(block.alt)}">` : `<p class="pf-missing">The image ${esc(block.path)} cannot be shown.</p>`)
  }

  private async all(blocks: readonly PosterBlock[], markdown: Markdown): Promise<string[]> {
    const out: string[] = []
    // One after the other, so citations are numbered in reading order.
    for (const block of blocks) out.push(await this.block(block, markdown))
    return out
  }

  /** The cited sources, in the order of their numbers. */
  async references(): Promise<string> {
    const items: string[] = []
    for (const [ref] of this.cites) {
      const listed = this.poster.status.sources.find((s) => s.ref === ref)
      const source = listed ? await yaml<SourceData>(this.poster, listed.record) : undefined
      const authors = (source?.csl?.author ?? []).map((a) => a.family ?? a.given ?? "").filter(Boolean)
      const who = authors.length > 3 ? `${authors[0]} et al.` : authors.join(", ")
      const year = source?.csl?.issued?.["date-parts"]?.[0]?.[0]
      items.push(`<li>${esc([who, source?.csl?.title ?? ref, year].filter(Boolean).join(". "))}</li>`)
    }
    return items.length > 0 ? `<ol class="pf-references">${items.join("")}</ol>` : ""
  }

  async panels(markdown: Markdown): Promise<string[]> {
    const out: string[] = []
    for (const [i, panel] of this.poster.status.panels.entries())
      out.push(`<section class="pf-panel"><h2>${i + 1}. ${await this.inline(panel.title)}</h2><div class="pf-panel-body">${(await this.all(panel.blocks, markdown)).join("")}</div></section>`)
    return out
  }
}

/** What keeps this sheet from being the printed version. */
export function draftReasons(poster: PosterModel): string[] {
  const { status } = poster
  const unsound = status.notOk.filter((p) => !(p.state === "partial" && status.poster.preliminary))
  return [
    status.errors > 0 ? `${status.errors} errors` : "",
    unsound.length > 0 ? `not ok: ${unsound.map((p) => p.ref).join(", ")}` : "",
    status.snapshot === null ? "no snapshot" : "",
    (status.changedSinceSnapshot?.length ?? 0) > 0 ? `changed since ${status.snapshot}` : "",
  ].filter(Boolean)
}

export async function drawSheet(poster: PosterModel, markdown: Markdown): Promise<Sheet> {
  const header = poster.status.poster
  const format = header.format && UNIT_PX[header.format.unit] && header.format.width > 0 && header.format.height > 0 ? header.format : DEFAULT_FORMAT
  const width = Math.round(format.width * UNIT_PX[format.unit]!)
  const height = Math.round(format.height * UNIT_PX[format.unit]!)
  const color = (value: string | undefined) => (value && /^#[0-9a-fA-F]{6}$/.test(value) ? value : undefined)
  const primary = color(header.theme?.primary)
  const accent = color(header.theme?.accent)
  // Type scales with the width of the sheet: about 22pt body text on a 36in sheet.
  const style = [`--w:${width}px`, `--h:${height}px`, `--base:${(width / 120).toFixed(2)}px`, primary ? `--primary:${primary}` : "", accent ? `--accent:${accent}` : ""].filter(Boolean).join(";")
  // Panels stand side by side; on an upright sheet two to a line.
  const columns = Math.max(1, format.width >= format.height ? poster.status.panels.length : Math.min(2, poster.status.panels.length))

  const drawing = new Drawing(poster)
  const title = await drawing.inline(header.title)
  const subtitle = header.subtitle ? `<p class="pf-subtitle">${await drawing.inline(header.subtitle)}</p>` : ""
  const people = [header.authors.map(esc).join(", "), header.credits ? esc(header.credits) : ""].filter(Boolean).join(" &middot; ")
  const panels = await drawing.panels(markdown)
  const preliminary = header.preliminary ? `<p class="pf-preliminary"><strong>Preliminary.</strong> ${await drawing.inline(header.preliminary)}</p>` : ""
  const logo = header.theme?.logo ? await dataUri(poster, header.theme.logo) : undefined
  const references = await drawing.references()
  const draft = draftReasons(poster)

  const html = [
    `<main class="pf-sheet" style="${style}">`,
    `<header class="pf-head"><h1>${title}</h1>${subtitle}${people ? `<p class="pf-people">${people}</p>` : ""}</header>`,
    `<div class="pf-panels" style="grid-template-columns:repeat(${columns}, minmax(0, 1fr))">${panels.join("")}</div>`,
    `<footer class="pf-foot">${logo ? `<img class="pf-logo" src="${logo}" alt="">` : ""}<div class="pf-foot-text">${header.footer ? `<p>${esc(header.footer)}</p>` : ""}${references}</div>`,
    `${preliminary}${header.event ? `<p class="pf-event">${esc(header.event)}</p>` : ""}</footer>`,
    draft.length > 0 ? `<p class="pf-draft">Draft: ${esc(draft.join("; "))}</p>` : "",
    `</main>`,
  ].join("")
  return { html, page: `${format.width}${format.unit} ${format.height}${format.unit}`, draft }
}
