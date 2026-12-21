import { esc } from "../study/format.ts"
import type { Column, GraphData, GraphNode } from "./graph.ts"
import { num, textWidth, wrapText } from "./text.ts"

// The study map: the nodes of graph.ts laid out in six columns and drawn as one SVG that public/map.js makes draggable.
// It uses classes, not colours, so the theme of the page decides how it looks. The same study always gives the same bytes.
// Every node is a link that opens its page in a new tab. Positions are only a starting layout: dragging is done in the browser and never written to the study.

/** The research cycle, in order. A hypothesis is at the earliest step that is not finished, as `paperflow status` reports it. */
export const STAGES = [
  { key: "questions", label: "Questions" },
  { key: "rule", label: "Rule" },
  { key: "data", label: "Data" },
  { key: "products", label: "Products" },
  { key: "verdict", label: "Verdict" },
  { key: "report", label: "Report" },
  { key: "done", label: "Done" },
] as const

export const stageName = (key: string) => STAGES.find((s) => s.key === key)?.label ?? key

export const VERDICTS = ["supported", "refuted", "mixed", "not_supported", "inconclusive", "untested"]

const KIND: Record<Column, string> = { source: "Source", hypothesis: "Hypothesis", question: "Question", dataset: "Dataset", product: "Product", section: "Report section" }

// Layout, in pixels.
const MARGIN = 40
const GAP = 60
const TOP = 52
const PAD = 12
const ROW_GAP = 16
const SMALL = 88
const TALL = 142

const COLUMNS: { column: Column; label: string; w: number }[] = [
  { column: "source", label: "SOURCES", w: 184 },
  { column: "hypothesis", label: "HYPOTHESES", w: 248 },
  { column: "question", label: "QUESTIONS", w: 232 },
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
    info: n.column === "question" ? undefined : n.info,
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
  const parts = [`${KIND[n.column]} ${n.id}`, n.title]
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

/** Far, middle and close views of a card. public/map.js picks one by the zoom, and CSS fades between them: far shows only the name and the colour, middle the facts, close one more line. */
function drawNode(n: GraphNode, box: MapBox, index: number): string {
  const text = box.w - 2 * PAD
  const gaps = gapLabel(n)
  const bad = n.tone === "bad"
  const hypothesis = n.column === "hypothesis"
  const classes = ["pf-node", `pf-k-${n.column}`, n.verdict ? `pf-v-${slug(n.verdict)}` : "pf-plain", n.stale ? "pf-node-stale" : "", n.gaps.length > 0 ? `pf-has-gaps pf-t-${n.tone}` : ""]
    .filter(Boolean)
    .join(" ")
  const verdict = (n.verdict ?? "untested").replace(/_/g, " ")
  const out: string[] = []
  out.push(
    `<a class="${classes}" style="--i:${index}" data-id="${esc(n.id)}" data-col="${n.column}" data-x="${num(box.x)}" data-y="${num(box.y)}" data-w="${box.w}" data-h="${box.h}" data-info="${esc(JSON.stringify(info(n)))}" transform="translate(${num(box.x)} ${num(box.y)})" href="${esc(n.href)}" target="_blank" rel="noopener" draggable="false" aria-label="${esc(label(n))}">`,
  )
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
    const current = stage ? STAGES.findIndex((s) => s.key === stage.key) : -1
    if (stage && current >= 0) {
      const sw = (text - (STAGES.length - 1) * 3) / STAGES.length
      STAGES.forEach((s, i) => {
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
  out.push("</a>")
  return out.join("\n")
}

/** The map as one SVG. A group `pf-world` carries the pan and zoom that public/map.js sets; everything inside is in map coordinates. */
export function drawMap(data: GraphData): string {
  const { boxes, width, height } = layout(data)
  const out: string[] = []
  out.push(
    `<svg class="pf-map-svg pf-lod-mid pf-intro" xmlns="http://www.w3.org/2000/svg" data-w="${width}" data-h="${height}" role="group" aria-label="${esc(`Map of ${data.title}`)}">`,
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
  for (const e of data.edges)
    out.push(
      `<path class="pf-edge${e.rel === "answers" ? " pf-edge-answers" : ""}" data-from="${esc(e.from)}" data-to="${esc(e.to)}"${e.rel ? ` data-rel="${e.rel}"` : ""} d="${edgePath(boxes.get(e.from)!, boxes.get(e.to)!)}"/>`,
    )
  out.push(`</g>`, `<g class="pf-nodes">`)
  for (const n of data.nodes)
    out.push(
      drawNode(
        n,
        boxes.get(n.id)!,
        COLUMNS.findIndex((c) => c.column === n.column),
      ),
    )
  out.push(`</g>`, `</g>`, `</svg>`)
  return out.join("\n")
}

/** The key to the colours and the stage track, as HTML. */
export function mapLegend(): string {
  const swatches = VERDICTS.map((v) => `<li><span class="pf-swatch pf-v-${v}"></span>${esc(v.replace(/_/g, " "))}</li>`).join("")
  const track = STAGES.map((s) => esc(s.label)).join(" · ")
  return `<ul class="pf-legend-list" aria-label="Recorded verdict colours">${swatches}</ul><p class="pf-aside">Stage track on a hypothesis: ${track}. Filled segments are finished, the outlined one is where it stands.</p><p class="pf-aside">A solid line is lineage: hypothesis, its questions, the data a question needs, the data derived from it, the products built from it. A dashed line joins a question to a product that answers it; a product with several dashed lines answers several questions.</p>`
}
