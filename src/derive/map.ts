import { esc } from "../study/format.ts"
import type { Column, GraphData, GraphNode } from "./graph.ts"
import { num, textWidth, wrapText } from "./text.ts"

// The study map: the nodes of graph.ts laid out in five columns and drawn as one SVG that public/map.js makes draggable.
// It uses classes, not colours, so the theme of the page decides how it looks. The same study always gives the same bytes.
// Every node is a link that opens its page in a new tab. Positions are only a starting layout: dragging is done in the browser and never written to the study.

/** The research cycle, in order. A hypothesis is at the earliest step that is not finished, as `paperflow status` reports it. */
export const STAGES = [
  { key: "rule", label: "Rule" },
  { key: "data", label: "Data" },
  { key: "products", label: "Products" },
  { key: "verdict", label: "Verdict" },
  { key: "report", label: "Report" },
  { key: "done", label: "Done" },
] as const

export const stageName = (key: string) => STAGES.find((s) => s.key === key)?.label ?? key

export const VERDICTS = ["supported", "refuted", "mixed", "not_supported", "inconclusive", "untested"]

const KIND: Record<Column, string> = { source: "Source", hypothesis: "Hypothesis", dataset: "Dataset", product: "Product", section: "Report section" }

// Layout, in pixels.
const MARGIN = 40
const GAP = 72
const TOP = 52
const PAD = 12
const ROW_GAP = 16
const SMALL = 76
const TALL = 118

const COLUMNS: { column: Column; label: string; w: number }[] = [
  { column: "source", label: "SOURCES", w: 184 },
  { column: "hypothesis", label: "HYPOTHESES", w: 248 },
  { column: "dataset", label: "DATA", w: 204 },
  { column: "product", label: "PRODUCTS", w: 184 },
  { column: "section", label: "REPORT", w: 244 },
]

const slug = (text: string) => text.replace(/[^a-z0-9_-]+/gi, "-").toLowerCase()
const heightOf = (n: GraphNode) => (n.column === "hypothesis" ? TALL : SMALL)

/** What the face of a node says about its gaps: the label of the only gap, or a count. */
export const gapLabel = (n: GraphNode) => (n.gaps.length === 0 ? "" : n.gaps.length === 1 ? n.gaps[0]!.label : `${n.gaps.length} gaps`)

/** The facts the inspector shows for a node. Kept as JSON in the node, so the browser needs no second copy of the study. */
function info(n: GraphNode) {
  const stage = n.stage
  return {
    id: n.id,
    kind: KIND[n.column],
    title: n.title,
    verdict: n.verdict,
    info: n.info,
    stale: n.stale || undefined,
    stage: stage ? { name: stageName(stage.key), done: stage.key === "done", skill: stage.skill, reason: stage.reason } : undefined,
    gaps: n.gaps,
    href: n.href,
  }
}

function label(n: GraphNode): string {
  const parts = [`${KIND[n.column]} ${n.id}`, n.title]
  if (n.verdict) parts.push(`verdict ${n.verdict.replace(/_/g, " ")}`)
  if (n.stage) parts.push(n.stage.key === "done" ? "stage done" : `stage ${stageName(n.stage.key)}, next ${n.stage.skill}`)
  if (n.info) parts.push(n.info)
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

/** The starting position of every node: its column, stacked and centred on the tallest column. */
export function layout(data: GraphData): { boxes: Map<string, MapBox>; width: number; height: number } {
  const xs = new Map<Column, number>()
  let x = MARGIN
  for (const c of COLUMNS) {
    xs.set(c.column, x)
    x += c.w + GAP
  }
  const width = x - GAP + MARGIN
  const byColumn = new Map<Column, GraphNode[]>(COLUMNS.map((c) => [c.column, data.nodes.filter((n) => n.column === c.column)]))
  const stackHeight = (nodes: GraphNode[]) => nodes.reduce((sum, n) => sum + heightOf(n), 0) + Math.max(0, nodes.length - 1) * ROW_GAP
  const tallest = Math.max(0, ...[...byColumn.values()].map(stackHeight))
  const boxes = new Map<string, MapBox>()
  for (const c of COLUMNS) {
    const nodes = byColumn.get(c.column) ?? []
    let y = TOP + (tallest - stackHeight(nodes)) / 2
    for (const n of nodes) {
      boxes.set(n.id, { x: xs.get(c.column)!, y, w: c.w, h: heightOf(n) })
      y += heightOf(n) + ROW_GAP
    }
  }
  return { boxes, width, height: TOP + tallest + MARGIN }
}

/** An edge leaves the right side of its source and enters the left side of its target. public/map.js draws it again with the same rule while a node is dragged. */
export function edgePath(a: MapBox, b: MapBox): string {
  const x1 = a.x + a.w
  const y1 = a.y + a.h / 2
  const y2 = b.y + b.h / 2
  const xm = x1 + (b.x - x1) / 2
  return `M${num(x1)} ${num(y1)} C${num(xm)} ${num(y1)} ${num(xm)} ${num(y2)} ${num(b.x)} ${num(y2)}`
}

function pill(text: string, right: number, y: number): string {
  const w = Math.ceil(textWidth(text) / 10) + 14
  const x = right - w
  return `<g class="pf-gap"><rect x="${num(x)}" y="${num(y)}" width="${w}" height="17" rx="8.5"/><text x="${num(x + w / 2)}" y="${num(y + 12.5)}" text-anchor="middle">${esc(text)}</text></g>`
}

function drawNode(n: GraphNode, box: MapBox): string {
  const text = box.w - 2 * PAD
  const gaps = gapLabel(n)
  const classes = ["pf-node", `pf-k-${n.column}`, n.verdict ? `pf-v-${slug(n.verdict)}` : "pf-plain", n.stale ? "pf-node-stale" : "", n.gaps.length > 0 ? "pf-has-gaps" : ""].filter(Boolean).join(" ")
  const out: string[] = []
  out.push(
    `<a class="${classes}" data-id="${esc(n.id)}" data-x="${num(box.x)}" data-y="${num(box.y)}" data-w="${box.w}" data-h="${box.h}" data-info="${esc(JSON.stringify(info(n)))}" transform="translate(${num(box.x)} ${num(box.y)})" href="${esc(n.href)}" target="_blank" rel="noopener" draggable="false" aria-label="${esc(label(n))}">`,
  )
  out.push(`<rect width="${box.w}" height="${box.h}" rx="8"/>`)
  out.push(`<text class="pf-node-id" x="${PAD}" y="19">${esc(n.id)}</text>`)

  if (n.column === "hypothesis") {
    out.push(`<text class="pf-node-verdict" x="${box.w - PAD}" y="19" text-anchor="end">${esc((n.verdict ?? "untested").replace(/_/g, " "))}</text>`)
    wrapText(n.title, text, 2).forEach((line, i) => out.push(`<text class="pf-node-title" x="${PAD}" y="${38 + 15 * i}">${esc(line)}</text>`))
    const stage = n.stage
    const current = stage ? STAGES.findIndex((s) => s.key === stage.key) : -1
    if (stage && current >= 0) {
      const sw = (text - 5 * 3) / 6
      STAGES.forEach((s, i) => {
        const state = stage.key === "done" || i < current ? "done" : i === current ? "now" : "todo"
        out.push(`<rect class="pf-seg pf-seg-${state}" x="${num(PAD + i * (sw + 3))}" y="70" width="${num(sw)}" height="6" rx="3"/>`)
      })
      out.push(`<text class="pf-node-stage" x="${PAD}" y="95">${esc(stageName(stage.key))}</text>`)
      out.push(`<text class="pf-node-info" x="${PAD}" y="111">${esc(wrapText(stage.key === "done" ? "Complete" : `Next: ${stage.skill}`, text, 1)[0] ?? "")}</text>`)
    } else out.push(`<text class="pf-node-info" x="${PAD}" y="95">Stage not reported</text>`)
    if (gaps) out.push(pill(gaps, box.w - PAD, 82))
  } else {
    if (gaps) out.push(pill(gaps, box.w - PAD, 6))
    wrapText(n.title, text, n.info ? 2 : 3).forEach((line, i) => out.push(`<text class="pf-node-title" x="${PAD}" y="${38 + 15 * i}">${esc(line)}</text>`))
    if (n.info) out.push(`<text class="pf-node-info" x="${PAD}" y="${box.h - 11}">${esc(wrapText(n.info, text, 1)[0] ?? "")}</text>`)
  }
  out.push("</a>")
  return out.join("\n")
}

/** The map as one SVG. A group `pf-world` carries the pan and zoom that public/map.js sets; everything inside is in map coordinates. */
export function drawMap(data: GraphData): string {
  const { boxes, width, height } = layout(data)
  const out: string[] = []
  out.push(
    `<svg class="pf-map-svg" xmlns="http://www.w3.org/2000/svg" data-w="${width}" data-h="${height}" role="group" aria-label="${esc(`Map of ${data.title}`)}">`,
    `<defs><pattern id="pf-dots" width="28" height="28" patternUnits="userSpaceOnUse"><circle class="pf-dot" cx="2" cy="2" r="1.2"/></pattern></defs>`,
    `<g class="pf-world">`,
    `<rect class="pf-ground" x="-6000" y="-6000" width="12000" height="12000" fill="url(#pf-dots)"/>`,
  )
  let x = MARGIN
  for (const c of COLUMNS) {
    out.push(`<text class="pf-col" x="${x}" y="30">${c.label}</text>`)
    x += c.w + GAP
  }
  out.push(`<g class="pf-edges">`)
  for (const e of data.edges) out.push(`<path class="pf-edge" data-from="${esc(e.from)}" data-to="${esc(e.to)}" d="${edgePath(boxes.get(e.from)!, boxes.get(e.to)!)}"/>`)
  out.push(`</g>`, `<g class="pf-nodes">`)
  for (const n of data.nodes) out.push(drawNode(n, boxes.get(n.id)!))
  out.push(`</g>`, `</g>`, `</svg>`)
  return out.join("\n")
}

/** The key to the colours and the stage track, as HTML. */
export function mapLegend(): string {
  const swatches = VERDICTS.map((v) => `<li><span class="pf-swatch pf-v-${v}"></span>${esc(v.replace(/_/g, " "))}</li>`).join("")
  const track = STAGES.map((s) => esc(s.label)).join(" · ")
  return `<ul class="pf-legend-list" aria-label="Recorded verdict colours">${swatches}</ul><p class="pf-aside">Stage track on a hypothesis: ${track}. Filled segments are finished, the outlined one is where it stands.</p>`
}
