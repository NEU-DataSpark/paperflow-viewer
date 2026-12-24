import { esc } from "../study/format.ts"
import type { Column, GraphData, GraphNode } from "./graph.ts"
import { num, textWidth, wrapText } from "./text.ts"
import { themeHue } from "./theme.ts"

// The study map: the nodes of graph.ts laid out in six columns and drawn as one SVG that public/map.js makes draggable.
// It uses classes, not colours, so the theme of the page decides how it looks. The same study always gives the same bytes.
// Every node is a link that opens its page in a new tab. Positions are only a starting layout: dragging is done in the browser and never written to the study.

/** The research cycle, in order. A hypothesis is at the earliest step that is not finished, as `paperflow status` reports it. */
export const STAGES = [
  { key: "innovation", label: "Innovation" },
  { key: "questions", label: "Questions" },
  { key: "rule", label: "Rule" },
  { key: "data", label: "Data" },
  { key: "products", label: "Products" },
  { key: "verdict", label: "Verdict" },
  { key: "report", label: "Report" },
  { key: "done", label: "Done" },
] as const

export const stageName = (key: string) => STAGES.find((s) => s.key === key)?.label ?? key

/** The steps the track of one hypothesis shows: the innovation step only when its records have it (see graph.ts). */
export const stagesOf = (innovation: boolean | undefined) => (innovation ? STAGES : STAGES.filter((s) => s.key !== "innovation"))

export const VERDICTS = ["supported", "refuted", "mixed", "not_supported", "inconclusive", "untested"]

const KIND: Record<Column, string> = {
  source: "Source",
  innovation: "Innovation",
  hypothesis: "Hypothesis",
  question: "Question",
  dataset: "Dataset",
  product: "Product",
  section: "Report section",
  paper: "Paper",
  paper_section: "Paper section",
  poster: "Poster",
}

// Layout, in pixels.
const MARGIN = 40
const GAP = 60
const TOP = 52
const PAD = 12
const ROW_GAP = 16
const SMALL = 88
const TALL = 142

// Within a column, what is derived from a card sits under it, one step in, joined by an elbow: the column reads as an outline.
const INDENT = 22
const MAX_INDENT = 4
const STEM = 9
const ENTRY = 14
const CORNER = 5

// A paper is a document of its own, so it does not take a seventh column of the lineage. It sits in a block to the right of the report, set apart by a wide gap and a frame:
// the card of the paper on top and its sections below like the outline of a document, tight and in reading order. A poster is a document too: one card in a frame of its own, under the papers.
const DOCK_GAP = 120
const DOCK_PAD = 14
const DOCK_CARD = 232
const DOCK_LABEL = 34
const PAPER_HEAD = 118
const PAPER_ROW = 58
const PAPER_ROW_GAP = 6
const PAPER_BLOCK_GAP = 28

// The compact face of a card, one size for every kind so that the whole study can be in view at a readable size. public/map-views.js places cards in this form; keep the two in step.
export const TILE = { w: 184, h: 42, hypothesisH: 82, id: 50 }

const COLUMNS: { column: Column; label: string; w: number }[] = [
  { column: "source", label: "SOURCES", w: 184 },
  { column: "innovation", label: "INNOVATIONS", w: 204 },
  { column: "hypothesis", label: "HYPOTHESES", w: 248 },
  { column: "question", label: "QUESTIONS", w: 232 },
  { column: "dataset", label: "DATA", w: 204 },
  { column: "product", label: "PRODUCTS", w: 184 },
  { column: "section", label: "REPORT", w: 244 },
]

/** The columns this study draws: the innovation column only when it records one. */
const columnsOf = (data: GraphData) => COLUMNS.filter((c) => c.column !== "innovation" || data.nodes.some((n) => n.column === "innovation"))

const slug = (text: string) => text.replace(/[^a-z0-9_-]+/gi, "-").toLowerCase()
const heightOf = (n: GraphNode) => (n.column === "hypothesis" ? TALL : n.column === "paper" || n.column === "poster" ? PAPER_HEAD : n.column === "paper_section" ? PAPER_ROW : SMALL)
/** Papers and posters stand in the block beside the lineage, not in a column of it. */
const isDocument = (n: GraphNode) => n.column === "paper" || n.column === "paper_section" || n.column === "poster"

/** What the face of a node says about its gaps: the label of the only gap, or a count. */
export const gapLabel = (n: GraphNode) => (n.gaps.length === 0 ? "" : n.gaps.length === 1 ? n.gaps[0]!.label : `${n.gaps.length} gaps`)

/** The facts the inspector shows for a node. Kept as JSON in the node, so the browser needs no second copy of the study. */
function info(n: GraphNode) {
  const stage = n.stage
  return {
    id: n.tag ?? n.id,
    kind: KIND[n.column],
    title: n.title,
    verdict: n.verdict,
    info: n.column === "question" || n.column === "paper_section" ? undefined : n.info,
    text: n.text,
    approach: n.approach,
    facts: n.facts,
    stale: n.stale || undefined,
    stage: stage ? { name: stageName(stage.key), done: stage.key === "done", skill: stage.skill, reason: stage.reason } : undefined,
    gaps: n.gaps,
    tone: n.tone,
    counts: n.counts,
    up: n.up,
    down: n.down,
    href: n.href,
  }
}

function label(n: GraphNode): string {
  const parts = [`${KIND[n.column]} ${n.tag ?? n.id}`, n.title]
  if (n.verdict) parts.push(`verdict ${n.verdict.replace(/_/g, " ")}`)
  if (n.stage) parts.push(n.stage.key === "done" ? "stage done" : `stage ${stageName(n.stage.key)}, next ${n.stage.skill}`)
  if (n.info) parts.push(n.info)
  for (const f of n.facts ?? []) parts.push(`${f.label} ${f.value}`)
  if (n.gaps.length > 0) parts.push(`${n.gaps.length} ${n.gaps.length === 1 ? "gap" : "gaps"}: ${n.gaps.map((g) => g.label).join(", ")}`)
  parts.push("opens in a new tab")
  return parts.join(", ").replace(/\s+/g, " ")
}

export interface MapBox {
  x: number
  y: number
  w: number
  h: number
}

export interface MapFrame {
  /** The slug of the paper or of the poster the frame holds. */
  paper?: string
  poster?: string
  x: number
  y: number
  w: number
  h: number
}

/**
 * The cards of one column in outline order: a card, then what is derived from it, then the next card. A card derived from several stands under the first of them;
 * a loop in the records is entered once. Without edges inside the column the order does not change.
 */
function outline(nodes: GraphNode[], edges: GraphData["edges"]): { node: GraphNode; depth: number; parent?: string }[] {
  const here = new Map(nodes.map((n) => [n.id, n]))
  const inside = edges.filter((e) => here.has(e.from) && here.has(e.to))
  const derived = new Set(inside.map((e) => e.to))
  const seen = new Set<string>()
  const out: { node: GraphNode; depth: number; parent?: string }[] = []
  const visit = (node: GraphNode, depth: number, parent?: string) => {
    if (seen.has(node.id)) return
    seen.add(node.id)
    out.push({ node, depth, parent })
    for (const e of inside) if (e.from === node.id) visit(here.get(e.to)!, depth + 1, node.id)
  }
  for (const n of nodes) if (!derived.has(n.id)) visit(n, 0)
  for (const n of nodes) visit(n, 0)
  return out
}

/** The starting position of every node: its column, stacked and centred on the tallest column. The papers and then the posters go in a framed block after the last column, from the top, one frame for each. */
export function layout(data: GraphData): { boxes: Map<string, MapBox>; tree: Set<string>; frames: MapFrame[]; width: number; height: number } {
  const xs = new Map<Column, number>()
  let x = MARGIN
  const columns = columnsOf(data)
  for (const c of columns) {
    xs.set(c.column, x)
    x += c.w + GAP
  }
  let width = x - GAP + MARGIN
  const study = data.nodes.filter((n) => !isDocument(n))
  const byColumn = new Map<Column, GraphNode[]>(columns.map((c) => [c.column, study.filter((n) => n.column === c.column)]))
  const stackHeight = (nodes: GraphNode[]) => nodes.reduce((sum, n) => sum + heightOf(n), 0) + Math.max(0, nodes.length - 1) * ROW_GAP
  const tallest = Math.max(0, ...[...byColumn.values()].map(stackHeight))
  const boxes = new Map<string, MapBox>()
  /** The edges drawn as the elbow of an outline, as `from\0to`. */
  const tree = new Set<string>()
  for (const c of columns) {
    const nodes = byColumn.get(c.column) ?? []
    let y = TOP + (tallest - stackHeight(nodes)) / 2
    for (const { node: n, depth, parent } of outline(nodes, data.edges)) {
      // A step in narrows the card and keeps its right side, where the lines leave, on the edge of the column.
      const indent = Math.min(depth, MAX_INDENT) * INDENT
      boxes.set(n.id, { x: xs.get(c.column)! + indent, y, w: c.w - indent, h: heightOf(n) })
      if (parent !== undefined && depth <= MAX_INDENT) tree.add(`${parent}\0${n.id}`)
      y += heightOf(n) + ROW_GAP
    }
  }
  let height = TOP + tallest + MARGIN

  const frames: MapFrame[] = []
  const slugs = [...new Set(data.nodes.filter((n) => n.column === "paper" || n.column === "paper_section").map((n) => n.paper ?? ""))]
  const documents = [
    ...slugs.map((paper) => ({ of: { paper }, nodes: data.nodes.filter((n) => isDocument(n) && n.column !== "poster" && (n.paper ?? "") === paper) })),
    ...data.nodes.filter((n) => n.column === "poster").map((n) => ({ of: { poster: n.poster ?? "" }, nodes: [n] })),
  ]
  if (documents.length > 0) {
    const frameX = width - MARGIN + DOCK_GAP
    let y = TOP - 16
    for (const { of, nodes } of documents) {
      let top = y + DOCK_LABEL
      for (const n of nodes) {
        boxes.set(n.id, { x: frameX + DOCK_PAD, y: top, w: DOCK_CARD, h: heightOf(n) })
        top += heightOf(n) + (n.column === "paper" ? ROW_GAP + 4 : PAPER_ROW_GAP)
      }
      const bottom = top - PAPER_ROW_GAP + DOCK_PAD
      frames.push({ ...of, x: frameX, y, w: DOCK_CARD + 2 * DOCK_PAD, h: bottom - y })
      y = bottom + PAPER_BLOCK_GAP
    }
    width = frameX + DOCK_CARD + 2 * DOCK_PAD + MARGIN
    height = Math.max(height, y - PAPER_BLOCK_GAP + MARGIN)
  }
  return { boxes, tree, frames, width, height }
}

/**
 * An edge leaves the right side of its source and enters the left side of its target. Between two cards of one column it goes down the step of the outline (`tree`)
 * or, for a second source, round the left side of the column, so it never runs behind a card. public/map.js draws it again with the same rule while a node is dragged.
 */
export function edgePath(a: MapBox, b: MapBox, tree = false): string {
  if (b.x < a.x + a.w && a.x < b.x + b.w) {
    const y = b.y + ENTRY
    const stem = a.x + STEM
    if (tree && b.x >= stem + CORNER && y >= a.y + a.h + CORNER) return `M${num(stem)} ${num(a.y + a.h)} V${num(y - CORNER)} Q${num(stem)} ${num(y)} ${num(stem + CORNER)} ${num(y)} H${num(b.x)}`
    return `M${num(a.x)} ${num(a.y + ENTRY)} H${num(Math.min(a.x, b.x) - STEM)} V${num(y)} H${num(b.x)}`
  }
  const x1 = a.x + a.w
  const y1 = a.y + a.h / 2
  const y2 = b.y + b.h / 2
  const xm = x1 + (b.x - x1) / 2
  return `M${num(x1)} ${num(y1)} C${num(xm)} ${num(y1)} ${num(xm)} ${num(y2)} ${num(b.x)} ${num(y2)}`
}

function pill(text: string, right: number, y: number, bad: boolean): string {
  const w = Math.ceil(textWidth(text) / 10) + 14
  const x = right - w
  return `<g class="pf-gap${bad ? " pf-gap-bad" : ""}"><rect x="${num(x)}" y="${num(y)}" width="${w}" height="17" rx="8.5"/><text x="${num(x + w / 2)}" y="${num(y + 12.5)}" text-anchor="middle">${esc(text)}</text></g>`
}

/** The verdict of a hypothesis as a solid chip, so it reads from afar. */
function chip(text: string, right: number, y: number): string {
  const w = Math.ceil(textWidth(text) / 10) + 14
  return `<g class="pf-vchip"><rect x="${num(right - w)}" y="${num(y)}" width="${w}" height="17" rx="8.5"/><text x="${num(right - w / 2)}" y="${num(y + 12.5)}" text-anchor="middle">${esc(text)}</text></g>`
}

/** The opening tag of a card: a link to its page that carries its place and the facts the inspector shows. */
function anchor(n: GraphNode, box: MapBox, index: number, classes: string, style = ""): string {
  const group = n.column === "poster" ? ` data-group="poster:${esc(n.poster ?? "")}"` : isDocument(n) ? ` data-group="paper:${esc(n.paper ?? "")}"` : ""
  return `<a class="${classes}" style="--i:${index}${style}" data-id="${esc(n.id)}" data-col="${n.column}"${group} data-x="${num(box.x)}" data-y="${num(box.y)}" data-w="${box.w}" data-h="${box.h}" data-info="${esc(JSON.stringify(info(n)))}" transform="translate(${num(box.x)} ${num(box.y)})" href="${esc(n.href)}" target="_blank" rel="noopener" draggable="false" aria-label="${esc(label(n))}">`
}

/** The compact face: the ID beside two lines of the title. A hypothesis keeps its verdict, its stage track and its next step, because progress is what the map is read for. */
function tile(n: GraphNode): string {
  const out: string[] = [`<g class="pf-tile">`]
  if (n.column === "hypothesis") {
    out.push(`<text class="pf-tile-id" x="10" y="17">${esc(n.id)}</text>`)
    out.push(`<text class="pf-tile-verdict" x="${TILE.w - 10}" y="17" text-anchor="end">${esc((n.verdict ?? "untested").replace(/_/g, " "))}</text>`)
    wrapText(n.title, TILE.w - 20, 2).forEach((line, i) => out.push(`<text class="pf-tile-title" x="10" y="${34 + 14 * i}">${esc(line)}</text>`))
    const stage = n.stage
    const steps = stagesOf(stage?.innovation)
    const current = stage ? steps.findIndex((s) => s.key === stage.key) : -1
    if (stage && current >= 0) {
      const sw = (TILE.w - 20 - (steps.length - 1) * 3) / steps.length
      steps.forEach((_, i) => {
        const state = stage.key === "done" || i < current ? "done" : i === current ? "now" : "todo"
        out.push(`<rect class="pf-seg pf-seg-${state}" x="${num(10 + i * (sw + 3))}" y="56" width="${num(sw)}" height="5" rx="2.5"/>`)
      })
    }
    const next = !stage || current < 0 ? "Stage not reported" : stage.key === "done" ? "Done" : `Next: ${stage.skill}`
    out.push(`<text class="pf-tile-next" x="10" y="75">${esc(wrapText(next, TILE.w - 44, 1)[0] ?? "")}</text>`)
  } else {
    const id = n.column === "paper" ? "Paper" : n.column === "poster" ? "Poster" : (n.tag ?? n.id)
    out.push(`<text class="pf-tile-id" x="9" y="25">${esc(id)}</text>`)
    const lines = wrapText(n.title, TILE.w - TILE.id - 8, 2)
    lines.forEach((line, i) => out.push(`<text class="pf-tile-title" x="${TILE.id}" y="${(lines.length === 1 ? 25 : 18) + 14 * i}">${esc(line)}</text>`))
  }
  if (n.gaps.length > 0) out.push(`<circle class="pf-far-dot" cx="${TILE.w - 1}" cy="${n.column === "hypothesis" ? 72 : 1}" r="4.5"/>`)
  out.push(`</g>`)
  return out.join("\n")
}

/**
 * A card of a paper or of a poster. A paper has one card and each section one, a poster has one card; drawn like a document, not like a record of the study: a bar on the left, square corners, no verdict, no stage track.
 * The section card says its ID, its title, its kind and where its text comes from; the paper card says how much is written and where the snapshot stands,
 * and the poster card how many panels it has, its snapshot and its event.
 */
function drawPaperNode(n: GraphNode, box: MapBox, index: number): string {
  const text = box.w - 2 * PAD - 4
  const x = PAD + 4
  const gaps = gapLabel(n)
  const head = n.column !== "paper_section"
  const classes = ["pf-node", `pf-k-${n.column}`, "pf-plain", n.gaps.length > 0 ? `pf-has-gaps pf-t-${n.tone}` : ""].filter(Boolean).join(" ")
  const tag = n.tag ?? n.id
  const out: string[] = [anchor(n, box, index, classes), `<rect width="${box.w}" height="${box.h}" rx="6"/>`, `<rect class="pf-paper-bar" width="4" height="${box.h}" rx="2"/>`]

  out.push(`<g class="pf-d pf-d-far">`, `<text class="pf-far-id" x="${x}" y="25">${esc(wrapText(tag, text / 1.5, 1)[0] ?? "")}</text>`)
  wrapText(n.title, text / 1.25, head ? 3 : 1).forEach((line, i) => out.push(`<text class="pf-far-title" x="${x}" y="${(head ? 50 : 46) + 19 * i}">${esc(line)}</text>`))
  if (n.gaps.length > 0) out.push(`<circle class="pf-far-dot" cx="${box.w - 17}" cy="17" r="6"/>`)
  out.push(`</g>`, `<g class="pf-d pf-d-mid">`, `<text class="pf-node-id" x="${x}" y="19">${esc(wrapText(tag, text - 80, 1)[0] ?? "")}</text>`)
  if (gaps) out.push(pill(gaps, box.w - PAD, 4, n.tone === "bad"))
  if (head) {
    wrapText(n.title, text, 2).forEach((line, i) => out.push(`<text class="pf-node-title" x="${x}" y="${42 + 15 * i}">${esc(line)}</text>`))
    out.push(`<text class="pf-node-info" x="${x}" y="${box.h - 28}">${esc(wrapText(n.info ?? "", text, 1)[0] ?? "")}</text>`)
    const venue = n.facts?.find((f) => (f.label === "Venue" || f.label === "Event") && f.value !== "not set")
    if (venue) out.push(`<text class="pf-node-info" x="${x}" y="${box.h - 11}">${esc(wrapText(venue.value, text, 1)[0] ?? "")}</text>`)
  } else {
    out.push(`<text class="pf-node-title" x="${x}" y="36">${esc(wrapText(n.title, text, 1)[0] ?? "")}</text>`)
    if (n.info) out.push(`<text class="pf-node-info" x="${x}" y="${box.h - 8}">${esc(wrapText(n.info, text, 1)[0] ?? "")}</text>`)
  }
  out.push(`</g>`, tile(n), `</a>`)
  return out.join("\n")
}

/** Far, middle and close views of a card. public/map.js picks one by the zoom, and CSS fades between them: far shows only the name and the colour, middle the facts, close one more line. */
function drawNode(n: GraphNode, box: MapBox, index: number): string {
  if (isDocument(n)) return drawPaperNode(n, box, index)
  const text = box.w - 2 * PAD
  const gaps = gapLabel(n)
  const bad = n.tone === "bad"
  const hypothesis = n.column === "hypothesis"
  const classes = ["pf-node", `pf-k-${n.column}`, n.verdict ? `pf-v-${slug(n.verdict)}` : "pf-plain", n.stale ? "pf-node-stale" : "", n.gaps.length > 0 ? `pf-has-gaps pf-t-${n.tone}` : ""]
    .filter(Boolean)
    .join(" ")
  const verdict = (n.verdict ?? "untested").replace(/_/g, " ")
  const out: string[] = []
  out.push(anchor(n, box, index, classes, hypothesis ? `;--th:${themeHue(n.id)}` : ""))
  out.push(`<rect width="${box.w}" height="${box.h}" rx="10"/>`)

  // Far: the name, at a size that stays readable when the whole study is in view.
  out.push(`<g class="pf-d pf-d-far">`)
  out.push(`<text class="pf-far-id" x="${PAD}" y="26">${esc(n.id)}</text>`)
  if (hypothesis) out.push(`<text class="pf-far-verdict" x="${box.w - PAD}" y="26" text-anchor="end">${esc(verdict)}</text>`)
  wrapText(n.title, text / 1.25, 2).forEach((line, i) => out.push(`<text class="pf-far-title" x="${PAD}" y="${hypothesis ? 52 + 19 * i : 50 + 19 * i}">${esc(line)}</text>`))
  if (n.gaps.length > 0) out.push(`<circle class="pf-far-dot" cx="${box.w - 17}" cy="${hypothesis ? box.h - 17 : 17}" r="6"/>`)
  out.push(`</g>`)

  // Middle: the facts of the card.
  out.push(`<g class="pf-d pf-d-mid">`)
  out.push(`<text class="pf-node-id" x="${PAD}" y="19">${esc(n.id)}</text>`)
  if (hypothesis) {
    out.push(chip(verdict, box.w - PAD, 5))
    wrapText(n.title, text, 2).forEach((line, i) => out.push(`<text class="pf-node-title" x="${PAD}" y="${42 + 15 * i}">${esc(line)}</text>`))
    out.push(`</g>`)
    const stage = n.stage
    const steps = stagesOf(stage?.innovation)
    const current = stage ? steps.findIndex((s) => s.key === stage.key) : -1
    if (stage && current >= 0) {
      const sw = (text - (steps.length - 1) * 3) / steps.length
      steps.forEach((_, i) => {
        const state = stage.key === "done" || i < current ? "done" : i === current ? "now" : "todo"
        out.push(`<rect class="pf-seg pf-seg-${state}" x="${num(PAD + i * (sw + 3))}" y="80" width="${num(sw)}" height="6" rx="3"/>`)
      })
    }
    out.push(`<g class="pf-d pf-d-mid">`)
    if (stage && current >= 0) {
      out.push(`<text class="pf-node-stage" x="${PAD}" y="106">${esc(stageName(stage.key))}</text>`)
      out.push(`<text class="pf-node-info" x="${PAD}" y="122">${esc(wrapText(stage.key === "done" ? "Complete" : `Next: ${stage.skill}`, text, 1)[0] ?? "")}</text>`)
    } else out.push(`<text class="pf-node-info" x="${PAD}" y="106">Stage not reported</text>`)
    if (n.counts) {
      const c = n.counts
      out.push(
        `<text class="pf-node-info pf-node-counts" x="${PAD}" y="${box.h - 9}">${c.questions} ${c.questions === 1 ? "question" : "questions"} · ${c.data} data · ${c.products} ${c.products === 1 ? "product" : "products"}</text>`,
      )
    }
    if (gaps) out.push(pill(gaps, box.w - PAD, 91, bad))
    out.push(`</g>`)
  } else {
    if (gaps) out.push(pill(gaps, box.w - PAD, 6, bad))
    wrapText(n.title, text, n.info ? 2 : 3).forEach((line, i) => out.push(`<text class="pf-node-title" x="${PAD}" y="${40 + 15 * i}">${esc(line)}</text>`))
    if (n.info) out.push(`<text class="pf-node-info" x="${PAD}" y="${box.h - 8}">${esc(wrapText(n.info, text, 1)[0] ?? "")}</text>`)
    out.push(`</g>`)
    if (n.extra) out.push(`<g class="pf-d pf-d-near"><text class="pf-node-extra" x="${PAD}" y="${n.info ? 66 : box.h - 8}">${esc(wrapText(n.extra, text, 1)[0] ?? "")}</text></g>`)
  }
  out.push(tile(n), "</a>")
  return out.join("\n")
}

/** The map as one SVG. A group `pf-world` carries the pan and zoom that public/map.js sets; everything inside is in map coordinates. */
export function drawMap(data: GraphData): string {
  const { boxes, tree, frames, width, height } = layout(data)
  const out: string[] = []
  out.push(
    `<svg class="pf-map-svg pf-lod-mid pf-intro" xmlns="http://www.w3.org/2000/svg" data-w="${width}" data-h="${height}" role="group" aria-label="${esc(`Map of ${data.title}`)}">`,
    `<defs><pattern id="pf-dots" width="28" height="28" patternUnits="userSpaceOnUse"><circle class="pf-dot" cx="2" cy="2" r="1.2"/></pattern></defs>`,
    `<g class="pf-world">`,
    `<rect class="pf-ground" x="-6000" y="-6000" width="12000" height="12000" fill="url(#pf-dots)"/>`,
  )
  let x = MARGIN
  const columns = columnsOf(data)
  for (const c of columns) {
    out.push(`<text class="pf-col" data-of="${c.column}" x="${x}" y="30">${c.label}</text>`)
    x += c.w + GAP
  }
  // The frame of a paper or a poster sets it apart from the lineage: it is a document that draws on the study, not another step of it.
  for (const f of frames)
    out.push(
      `<g class="pf-dock" ${f.poster === undefined ? `data-paper="${esc(f.paper ?? "")}"` : `data-poster="${esc(f.poster)}"`}><rect x="${f.x}" y="${num(f.y)}" width="${f.w}" height="${num(f.h)}" rx="16"/><text class="pf-col" x="${f.x + DOCK_PAD}" y="${num(f.y + 22)}">${f.poster === undefined ? "PAPER" : "POSTER"}</text></g>`,
    )
  out.push(`<g class="pf-edges">`)
  for (const e of data.edges) {
    const step = tree.has(`${e.from}\0${e.to}`)
    out.push(
      `<path class="pf-edge${e.rel ? ` pf-edge-${e.rel}` : ""}" data-from="${esc(e.from)}" data-to="${esc(e.to)}"${e.rel ? ` data-rel="${e.rel}"` : ""}${step ? " data-tree" : ""} d="${edgePath(boxes.get(e.from)!, boxes.get(e.to)!, step)}"/>`,
    )
  }
  out.push(`</g>`, `<g class="pf-nodes">`)
  // In the order of the layout, so the Tab key walks a column as it is seen.
  const byId = new Map(data.nodes.map((n) => [n.id, n]))
  for (const [id, box] of boxes) {
    const n = byId.get(id)!
    out.push(drawNode(n, box, isDocument(n) ? columns.length : columns.findIndex((c) => c.column === n.column)))
  }
  out.push(`</g>`, `</g>`, `</svg>`)
  return out.join("\n")
}

/** The key to the colours and the stage track, as HTML. */
export function mapLegend(papers = false, posters = false, innovations = false): string {
  const swatches = VERDICTS.map((v) => `<li><span class="pf-swatch pf-v-${v}"></span>${esc(v.replace(/_/g, " "))}</li>`).join("")
  const track = stagesOf(innovations)
    .map((s) => esc(s.label))
    .join(" · ")
  return `<ul class="pf-legend-list" aria-label="Recorded verdict colours">${swatches}</ul><p class="pf-aside">Stage track on a hypothesis: ${track}. Filled segments are finished, the outlined one is where it stands.</p><p class="pf-aside">A solid line is lineage: hypothesis, its questions, the data a question needs, the data derived from it, the products built from it. Only direct steps are drawn: a line that a longer path already covers is left out. Data derived from other data sits under it, one step in. A dashed line joins a question to a product that answers it when no data leads there; the cards name every answer either way.</p>${
    innovations ? `<p class="pf-aside">An innovation stands between the prior work it goes beyond and the hypothesis it is new in.</p>` : ""
  }${
    papers
      ? `<p class="pf-aside">A framed block on the right labelled PAPER is a paper. It is a document that draws on the study, so it is not a step of the lineage: its sections are listed in reading order, and the dotted lines to what each one answers and uses show only while a card on either end is lit.</p>`
      : ""
  }${
    posters
      ? `<p class="pf-aside">A framed block labelled POSTER is a poster, one card. Dotted lines lead to it from the hypotheses, products and sources it shows or cites, and show only while a card on either end is lit. Here too a line that a longer path covers is left out; the card names every reference.</p>`
      : ""
  }`
}
