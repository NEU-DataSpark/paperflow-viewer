import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { extname, posix } from "node:path"

import { chartCard, chartFigure, productChartData } from "../derive/charts.ts"
import { graphData, type GraphData, type GraphNode } from "../derive/graph.ts"
import { drawMap, gapLabel, mapLegend, STAGES, stageName, stagesOf } from "../derive/map.ts"
import { checkText, gauge, observe, whereText, type Observation } from "../derive/rules.ts"
import { dateState, localDate, timeline } from "../derive/schedule.ts"
import { themeHue } from "../derive/theme.ts"
import { cell, esc, formatValue, parseCsv } from "./format.ts"
import { isRetired, linkRefs, linkTargets, type Ref } from "./metamodel.ts"
import { outputsPage } from "./output-pages.ts"
import { posterPages } from "./poster-pages.ts"
import { paperPages } from "./paper-pages.ts"
import { insideStudy } from "./load.ts"
import type {
  PosterModel,
  Column,
  DatasetData,
  HypothesisData,
  Kind,
  Obj,
  ProductData,
  ProductEnvelope,
  InnovationData,
  QuestionData,
  RuleData,
  RuleTest,
  ScheduleRow,
  SectionData,
  SourceData,
  StudyModel,
  StudyState,
} from "./types.ts"

// Turns what a study records into the pages of the site: Markdown with a little inline HTML. The pages arrange; they never judge or compute.

/** A document the header links to. `href` already carries the base path. */
export interface HeaderLink {
  label: string
  href: string
  title?: string
  newTab?: boolean
}

export interface Page {
  /** Slug below the site root, for example `data/d-001`. */
  id: string
  title: string
  description?: string
  /** Label in the sidebar, when the title is too long for it. */
  label?: string
  order: number
  body: string
  /** `splash` has no sidebar and no table of contents: the page is the map. */
  template?: "splash"
  /** `reading` stacks the sections one under the other at reading width, as in a document (the full text of a paper); by default short sections may sit side by side. */
  layout?: "reading"
  /** The overview page of a poster carries the poster, for its sheet: a page of its own that the site around it is not part of. */
  poster?: PosterModel
  /** The overview page of a paper carries its PDF, for the route that serves it (src/pages/papers/[paper]/paper.pdf.ts). */
  pdf?: { slug: string; file: string }
  /** The outputs page carries the links of the header (src/components/SocialIcons.astro). */
  links?: HeaderLink[]
}

/** The sections of the sidebar, in order, and the folder each one lives in. */
export const SECTIONS = [
  { dir: "sources", label: "Sources", kind: "source" },
  { dir: "hypotheses", label: "Hypotheses", kind: "hypothesis" },
  { dir: "innovations", label: "Innovations", kind: "innovation" },
  { dir: "questions", label: "Questions", kind: "question" },
  { dir: "data", label: "Data", kind: "dataset" },
  { dir: "rules", label: "Rules", kind: "rule" },
  { dir: "products", label: "Products", kind: "product" },
] as const satisfies readonly { dir: string; label: string; kind: Kind }[]

const DIR: Partial<Record<Kind, string>> = Object.fromEntries(SECTIONS.map((s) => [s.kind, s.dir]))

export const slug = (id: string) => id.toLowerCase().replace(/[^a-z0-9_-]+/g, "-")
export const pageId = (kind: Kind, id: string) => `${DIR[kind]}/${slug(id)}`

export const clip = (text: string, length: number) => (text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text)
const list = (items: readonly string[] | undefined) => (items && items.length > 0 ? items.join(", ") : "-")
export const code = (text: unknown) => `\`${String(text).replace(/`/g, "'")}\``

function json(value: unknown): string {
  return `\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``
}

/** The questions a product answers, as declared and as recorded in its envelope. */
const answersOf = (p: Obj<ProductData>): string[] => linkTargets(p, "answers").sort()

/** A Markdown table. A cell is already escaped by the caller (`cell`) or holds Markdown on purpose. */
export function table(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  if (rows.length === 0) return "_None._"
  const lines = [`| ${headers.join(" | ")} |`, `| ${headers.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n")
  // The wrapper makes the table a grid (src/render/blocks.ts, public/blocks.js); the blank lines keep the table Markdown.
  return `<div class="pf-tablewrap pf-grid">\n\n${lines}\n\n</div>`
}

/** A due date as a table cell: the date, and an `overdue` badge when the stage is not finished and the date has passed. `today` is the local day of the render. */
export function dueText(due: string | undefined, today: string): string {
  if (due === undefined) return "-"
  const late = dateState({ finished: false, due }, today)
  return `${esc(due)}${late ? ` ${badge(late)}` : ""}`
}

export function badge(status: string | undefined): string {
  const name = status ?? "none"
  return `<span class="pf-badge pf-${esc(name.replace(/[^a-z0-9_-]+/gi, "-").toLowerCase())}">${esc(name)}</span>`
}

/** A boxed note. Plain HTML on one line, so the Markdown processor leaves the (already escaped) text alone. */
export function note(kind: "note" | "caution" | "danger", title: string, text: string): string {
  return `<div class="pf-note pf-note-${kind}"><strong>${esc(title)}</strong> ${text}</div>`
}

interface ProductTable {
  rows: Record<string, string>[]
  byKey: Map<string, Record<string, string>>
}

/** Everything the page builders share: the model, the base path and a way to read files of the study. */
export class Context {
  readonly byId = new Map<string, Obj>()
  readonly figures = new Map<string, { ref: string; recorded: string; shown: string }>()
  readonly model: StudyModel
  readonly base: string
  /** The local day of the render (YYYY-MM-DD). Overdue and late are judged against it; the CLI never does. */
  readonly today: string
  constructor(model: StudyModel, base: string, today: string) {
    this.model = model
    this.base = base
    this.today = today
    for (const o of model.objects) this.byId.set(o.id, o)
  }

  of<T>(kind: Kind): Obj<T>[] {
    return this.model.objects.filter((o) => o.kind === kind) as unknown as Obj<T>[]
  }

  /** The URL of a page. The home page (the map) is `url("")`: the base itself, never `//`, which a browser reads as a link to another host. */
  url(path: string): string {
    const root = this.base.replace(/\/$/, "")
    return path ? `${root}/${path}/` : `${root}/`
  }

  /** A link to the page of an object, or its plain ID when the study has no such object. */
  link(id: string): string {
    const o = this.byId.get(id)
    if (!o) return code(id)
    // An entity: `public/blocks.js` shows a peek card for it and lights the same ID elsewhere on the page.
    const href = o.kind === "section" ? `${this.url("report")}#${slug(id)}` : this.url(pageId(o.kind, id))
    return `<a class="pf-ent" data-kind="${o.kind}" data-id="${esc(id)}" href="${href}">${esc(id)}</a>`
  }

  links(ids: readonly string[] | undefined): string {
    return ids && ids.length > 0 ? ids.map((id) => this.link(id)).join(", ") : "-"
  }

  /** Links to the targets of a versioned reference, each with the version it names: `r@2`. */
  refs(refs: readonly Ref[]): string {
    return refs.length > 0 ? refs.map((r) => `${this.link(r.id)}${r.version === undefined ? "" : `@${esc(r.version)}`}`).join(", ") : "-"
  }

  async read(relative: string): Promise<string | undefined> {
    const full = insideStudy(this.model.root, relative)
    return full && existsSync(full) ? readFile(full, "utf8") : undefined
  }

  async readBuffer(relative: string): Promise<Buffer | undefined> {
    const full = insideStudy(this.model.root, relative)
    return full && existsSync(full) ? readFile(full) : undefined
  }

  private readonly tables = new Map<string, Promise<ProductTable | undefined>>()

  /** The data table of a product: its rows keyed by column name, and the same rows by key. Read once. */
  table(productId: string): Promise<ProductTable | undefined> {
    let table = this.tables.get(productId)
    if (!table) {
      table = this.readTable(productId)
      this.tables.set(productId, table)
    }
    return table
  }

  private async readTable(productId: string): Promise<ProductTable | undefined> {
    const o = this.byId.get(productId) as Obj<ProductData> | undefined
    const output = o?.data.envelope?.outputs?.find((x) => x.role === "data")
    const csv = o && output ? await this.read(posix.join(posix.dirname(o.file), output.path)) : undefined
    if (csv === undefined) return undefined
    const { rows } = parseCsv(csv)
    const keys = o?.data.envelope?.key ?? []
    return { rows, byKey: new Map(rows.map((r) => [keys.map((k) => r[k] ?? "").join("|"), r])) }
  }

  /** The questions of a hypothesis that are still asked, by ID. */
  questionsOf(hypothesis: string): Obj<QuestionData>[] {
    return this.of<QuestionData>("question")
      .filter((q) => linkTargets(q, "question-of").includes(hypothesis) && !isRetired(q))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  }

  /** The innovations of a hypothesis that are still claimed, by ID. */
  innovationsOf(hypothesis: string): Obj<InnovationData>[] {
    return this.of<InnovationData>("innovation")
      .filter((i) => linkTargets(i, "innovation-of").includes(hypothesis) && !isRetired(i))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  }

  /** The products that answer a question. */
  answeredBy(question: string): Obj<ProductData>[] {
    return this.of<ProductData>("product").filter((p) => answersOf(p).includes(question))
  }

  /** The questions that need a dataset. */
  neededBy(dataset: string): Obj<QuestionData>[] {
    return this.of<QuestionData>("question").filter((q) => linkTargets(q, "data_needs").includes(dataset))
  }

  staleReason(id: string): string | undefined {
    return this.model.stale.find((s) => s.id === id)?.reason
  }

  private graphCache?: GraphData
  private nodes?: Map<string, GraphNode>

  /** The study as the map reads it: nodes with their gaps, tone and stage, and the edges between them. Read once, shared by the map and the record heads. */
  graph(): GraphData {
    if (!this.graphCache) {
      const model = this.model
      this.graphCache = graphData({
        title: model.info.title,
        objects: model.objects,
        stale: model.stale,
        stages: model.stages.hypotheses,
        issues: model.issues,
        hashIssues: model.verify.issues,
        href: (kind, id) => (kind === "section" ? `${this.url("report")}#${slug(id)}` : this.url(pageId(kind as Kind, id))),
        papers: model.papers,
        paperHref: (paper, section) => this.url(`papers/${paper.slug}${section ? `/${slug(section)}` : ""}`),
        posters: model.posters,
        posterHref: (poster) => this.url(`posters/${slug(poster.slug)}`),
      })
    }
    return this.graphCache
  }

  /** The node of an object on the map, when the map draws it. */
  node(id: string): GraphNode | undefined {
    this.nodes ??= new Map(this.graph().nodes.map((n) => [n.id, n]))
    return this.nodes.get(id)
  }
}

// --- Record head ----------------------------------------------------------------------------------------------------------------------------

const KIND_LABEL: Partial<Record<Kind, string>> = { source: "Source", hypothesis: "Hypothesis", innovation: "Innovation", question: "Question", dataset: "Dataset", rule: "Rule", product: "Product" }

interface Head {
  /** Status badges, already HTML. */
  badges: string[]
  /** Label and value (already HTML) of the facts the records give for this object. Empty values are left out. */
  facts?: [string, string | undefined][]
  /** The recorded verdict of a hypothesis: it tints the head as it tints the card on the map. */
  verdict?: string
  /** The stage of a hypothesis, as `paperflow status` reports it. */
  stage?: { key: string; skill: string; reason: string; innovation?: boolean }
}

/** The stage track of a hypothesis: the steps of the research cycle, done, current and ahead, as on its card on the map. */
export function stageTrack(key: string, innovation = false): string {
  const steps = stagesOf(innovation)
  const current = steps.findIndex((s) => s.key === key)
  const items = steps.map((s, i) => {
    const state = key === "done" || i < current ? "done" : i === current ? "now" : "ahead"
    return `<li class="pf-seg pf-seg-${state}"${state === "now" ? ' aria-current="step"' : ""}>${esc(s.label)}</li>`
  })
  return `<ol class="pf-track" aria-label="Stage ${esc(stageName(key))}${current >= 0 ? `, step ${current + 1} of ${steps.length}` : ""}">${items.join("")}</ol>`
}

/**
 * The head of the page of a record: what kind of record it is, its badges, its stage and next skill, its gaps and a few facts, all read from the records.
 * It is the card of the object on the map, close up: the verdict tints it, a gap takes its border. One line of HTML, so the Markdown processor leaves it alone.
 */
export function recordHead(ctx: Context, kind: Kind, id: string, head: Head): string {
  const node = ctx.node(id)
  const gaps = node?.gaps ?? []
  const facts = (head.facts ?? []).filter((f): f is [string, string] => f[1] !== undefined && f[1] !== "")
  const verdict = head.verdict && head.verdict !== "untested" ? head.verdict : undefined
  const attrs = [
    `class="pf-head not-content${verdict ? ` pf-v-${esc(verdict)}` : ""}"`,
    `data-kind="${kind}"`,
    `data-tone="${node?.tone ?? "clear"}"`,
    kind === "hypothesis" ? `style="--th: ${themeHue(id)}"` : "",
  ].filter(Boolean)
  const out: string[] = [`<div ${attrs.join(" ")}>`]
  out.push(`<div class="pf-head-top"><span class="pf-head-kind">${esc(KIND_LABEL[kind] ?? kind)}</span>${head.badges.filter(Boolean).join(" ")}</div>`)
  if (head.stage) {
    out.push(stageTrack(head.stage.key, head.stage.innovation))
    const skill = head.stage.key === "done" || head.stage.skill === "none" ? "" : `<code>${esc(head.stage.skill)}</code> `
    out.push(`<p class="pf-head-next"><span class="pf-head-label">${head.stage.key === "done" ? "Done" : "Next"}</span> ${skill}${esc(head.stage.reason)}</p>`)
  }
  if (gaps.length > 0)
    out.push(
      `<ul class="pf-head-gaps" aria-label="Gaps the records show">${gaps.map((g) => `<li><span class="pf-gap-pill" data-tone="${node?.tone ?? "warn"}">${esc(g.label)}</span> ${esc(g.detail)}</li>`).join("")}</ul>`,
    )
  if (facts.length > 0) out.push(`<dl class="pf-head-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join("")}</dl>`)
  out.push("</div>")
  return out.join("")
}

// --- Messages -------------------------------------------------------------------------------------------------------------------------------

/**
 * Shown when there is no readable study. The pages the sidebar links to still exist, because Starlight refuses a sidebar entry that has no page,
 * and the site must be able to start before a study is attached.
 */
function messagePage(title: string, kind: "caution" | "danger", message: string): Page[] {
  const waiting = "_Nothing to show until a study can be read._"
  return [
    { id: "index", title, order: 0, body: note(kind, title, esc(message).replace(/\n/g, "<br>")) },
    { id: "overview", title: "Overview", order: 0, body: waiting },
    { id: "team", title: "Team", order: 0, body: waiting },
    { id: "schedule", title: "Schedule", order: 0, body: waiting },
    ...SECTIONS.map((s): Page => ({ id: `${s.dir}/index`, title: s.label, label: `All ${s.label.toLowerCase()}`, order: 0, body: waiting })),
    { id: "verdicts", title: "Verdicts", order: 0, body: waiting },
    { id: "outputs", title: "Outputs", label: "All outputs", order: 0, body: waiting },
    { id: "report", title: "Report", order: 0, body: waiting },
    { id: "presentation", title: "Presentation", order: 0, body: waiting },
    { id: "papers/index", title: "Papers", label: "All papers", order: 0, body: waiting },
  ]
}

// --- Overview -------------------------------------------------------------------------------------------------------------------------------

function overview(ctx: Context): Page {
  const { model } = ctx
  const errors = model.issues.filter((i) => i.severity === "error")
  const warnings = model.issues.filter((i) => i.severity !== "error")
  const hypotheses = ctx.of<HypothesisData>("hypothesis").filter((h) => !isRetired(h))
  const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

  const out: string[] = []
  if (model.info.purpose) out.push(esc(model.info.purpose), "")
  // The records of the study, one link per kind to its list: a count, not a score.
  const index: [Kind, number, string, string, string][] = [
    ["source", ctx.of("source").length, "source", "sources", "sources"],
    ["hypothesis", hypotheses.length, "hypothesis", "hypotheses", "hypotheses"],
    ...(ctx.of("innovation").length > 0 ? [["innovation", ctx.of("innovation").length, "innovation", "innovations", "innovations"] as [Kind, number, string, string, string]] : []),
    ["question", ctx.of("question").length, "question", "questions", "questions"],
    ["dataset", ctx.of("dataset").length, "dataset", "datasets", "data"],
    ["rule", ctx.of("rule").length, "rule", "rules", "rules"],
    ["product", ctx.of("product").length, "product", "products", "products"],
    ["section", ctx.of("section").length, "report section", "report sections", "report"],
  ]
  out.push(
    `<nav class="pf-index not-content" aria-label="Records of the study"><span class="pf-index-study">Study <code>${esc(model.info.name)}</code></span>${index
      .map(([kind, n, one, many, dir]) => `<a class="pf-index-item" data-kind="${kind}" href="${ctx.url(dir)}"><span class="pf-index-n">${n}</span> ${n === 1 ? one : many}</a>`)
      .join("")}</nav>`,
    "",
  )
  if (errors.length > 0) out.push(note("danger", `${count(errors.length, "error")} in the study.`, "The records below may be incomplete until these are fixed."), "")
  out.push(
    `<p class="pf-status">${badge(errors.length === 0 ? "valid" : "invalid")} ${errors.length} errors, ${warnings.length} warnings · ${badge(model.verify.ok ? "hashes ok" : "hash mismatch")} ${model.verify.checked} recorded hashes checked · ${badge(model.stale.length === 0 ? "none stale" : "stale")} ${model.stale.length} stale products</p>`,
    "",
  )

  if (model.papers.length > 0)
    out.push(
      `${count(model.papers.length, "paper")} draw${model.papers.length === 1 ? "s" : ""} on this study: ${model.papers.map((p) => `[${esc(p.title)}](${ctx.url(`papers/${p.slug}`)})`).join(", ")}.`,
      "",
    )
  out.push(`The [map](${ctx.url("")}) draws these records as one graph you can drag, with the stage of each hypothesis, the questions it is split into, and what is missing.`, "")

  out.push("## Where each hypothesis stands", "", "The stage is the earliest step of the research cycle that is not finished. It is read from the records and judges nothing.", "")
  out.push(
    table(
      ["Hypothesis", "Title", "Stage", "Next skill", "Why", "Assignee", "Due"],
      model.stages.hypotheses.map((h) => [ctx.link(h.id), cell(h.title), badge(stageName(h.stage)), code(h.skill), cell(h.reason), cell(h.assignee ?? "-"), dueText(h.due, ctx.today)]),
    ),
    "",
  )

  out.push("## Recorded verdicts", "")
  out.push(
    table(
      ["Hypothesis", "Verdict", "Judged by"],
      hypotheses.map((h) => [`${ctx.link(h.id)} ${cell(h.data.title)}`, badge(h.data.verdict?.status ?? "untested"), cell(h.data.verdict?.judged_by ?? "-")]),
    ),
    "",
  )

  if (model.issues.length > 0) {
    out.push("## Issues", "")
    out.push(
      table(
        ["Severity", "Code", "Object", "Message"],
        model.issues.map((i) => [badge(i.severity), code(i.code), i.id ? ctx.link(i.id) : "-", cell(i.message)]),
      ),
      "",
    )
  }
  if (!model.verify.ok)
    out.push(
      "## Hash check",
      "",
      table(
        ["Code", "Object", "Message"],
        model.verify.issues.map((i) => [code(i.code), i.id ? ctx.link(i.id) : "-", cell(i.message)]),
      ),
      "",
    )
  return { id: "overview", title: model.info.title, label: "Overview", description: model.info.purpose, order: 0, body: out.join("\n") }
}

// --- Map ------------------------------------------------------------------------------------------------------------------------------------

/** Drawn here, one stroke weight, so the search box needs no icon font. */
const ICON = {
  search: `<svg class="pf-icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/></svg>`,
  clear: `<svg class="pf-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>`,
}

/** The home page: the study as a map to drag around, with where each hypothesis stands beside it. Plain HTML without blank lines, so the Markdown processor leaves it alone. */
function mapPage(ctx: Context): Page {
  const { model } = ctx
  const data = ctx.graph()
  const errors = model.issues.filter((i) => i.severity === "error").length
  const warnings = model.issues.length - errors
  const base = { title: model.info.title, description: model.info.purpose, order: 0, template: "splash" as const }

  if (data.nodes.length === 0) return { id: "index", ...base, body: note("caution", "This study has no objects yet.", "The map fills in as sources, hypotheses, data and products are added.") }

  /** Study text on one line: a blank line would end the HTML block. */
  const one = (text: string) => esc(text.replace(/\s+/g, " ").trim())
  const nodeLink = (n: GraphNode) => `<a class="pf-open" href="${esc(n.href)}" target="_blank" rel="noopener" title="Opens in a new tab" aria-label="${esc(`Open ${n.id} in a new tab`)}">Open</a>`
  const hypotheses = data.nodes.filter((n) => n.column === "hypothesis")
  const stages = STAGES.map((st) => ({ st, items: hypotheses.filter((h) => h.stage?.key === st.key) })).filter((g) => g.items.length > 0)
  const unreported = hypotheses.filter((h) => !h.stage)
  /** The assignee and due date of the current stage, with `overdue` when it has passed; empty when the plan sets neither. */
  const planLine = (stage: { assignee?: string; due?: string }) => {
    if (!stage.assignee && !stage.due) return ""
    const late = stage.due ? dateState({ finished: false, due: stage.due }, ctx.today) : undefined
    return `<div class="pf-li-why">${one([stage.assignee ? `assigned to ${stage.assignee}` : "", stage.due ? `due ${stage.due}` : "", late ?? ""].filter(Boolean).join(", "))}</div>`
  }
  const item = (h: GraphNode) =>
    `<li><button type="button" class="pf-locate" data-focus="${esc(h.id)}"><span class="pf-li-id">${esc(h.id)}</span> ${one(h.title)}</button>${nodeLink(h)}${
      h.stage && h.stage.key !== "done" ? `<div class="pf-li-next">Next: ${one(h.stage.skill)}</div><div class="pf-li-why">${one(h.stage.reason)}</div>${planLine(h.stage)}` : ""
    }${h.gaps.length > 0 ? `<div class="pf-li-gap">${one(gapLabel(h))}</div>` : ""}</li>`
  const group = (title: string, items: GraphNode[], open: boolean) =>
    `<details class="pf-group"${open ? " open" : ""}><summary>${esc(title)} <span class="pf-count">${items.length}</span></summary><ul>${items.map(item).join("")}</ul></details>`

  const gapped = data.nodes.filter((n) => n.gaps.length > 0)
  const chips = [
    { key: "gaps", label: "Has gaps", count: gapped.length },
    { key: "stale", label: "Stale", count: data.nodes.filter((n) => n.stale).length },
    { key: "progress", label: "In progress", count: hypotheses.filter((h) => h.stage && h.stage.key !== "done").length },
  ].filter((c) => c.count > 0)
  const gapItems = gapped.flatMap((n) =>
    n.gaps.map(
      (g) =>
        `<li><button type="button" class="pf-locate" data-focus="${esc(n.id)}"><span class="pf-li-id">${esc(n.tag ?? n.id)}</span> ${one(g.label)}</button>${nodeLink(n)}<div class="pf-li-why">${one(g.detail)}</div></li>`,
    ),
  )

  const papers = data.nodes.filter((n) => n.column === "paper")
  const paperItem = (n: GraphNode) => {
    const paper = model.papers.find((p) => `paper:${p.slug}` === n.id)!
    const pending = paper.reviews.filter((r) => r.disposition === "pending").length
    const state = [
      `${paper.sections.filter((x) => x.written).length} of ${paper.sections.length} sections written`,
      paper.snapshot ? `snapshot ${paper.snapshot}` : "no snapshot",
      pending > 0 ? `${pending} reviews pending` : "",
    ].filter(Boolean)
    return `<li><button type="button" class="pf-locate" data-focus="${esc(n.id)}"><span class="pf-li-id">${esc(n.tag ?? n.id)}</span> ${one(n.title)}</button>${nodeLink(n)}<div class="pf-li-why">${one(state.join(" · "))}</div></li>`
  }

  const posters = data.nodes.filter((n) => n.column === "poster")
  const posterItem = (n: GraphNode) =>
    `<li><button type="button" class="pf-locate" data-focus="${esc(n.id)}"><span class="pf-li-id">${esc(n.tag ?? n.id)}</span> ${one(n.title)}</button>${nodeLink(n)}<div class="pf-li-why">${one(n.info ?? "")}</div></li>`

  const html = [
    `<div class="pf-map" data-study="${esc(model.info.name)}">`,
    `<h1 class="pf-sr">${one(model.info.title)}</h1>`,
    `<div class="pf-map-bar"><div class="pf-bar-row"><strong class="pf-map-title">${one(model.info.title)}</strong><span class="pf-status">${badge(errors === 0 ? "valid" : "invalid")} ${errors} errors, ${warnings} warnings ${badge(model.verify.ok ? "hashes ok" : "hash mismatch")} ${model.verify.checked} hashes ${badge(model.stale.length === 0 ? "none stale" : "stale")} ${model.stale.length} stale</span></div>`,
    `<div class="pf-bar-row pf-bar-tools"><div class="pf-views" role="group" aria-label="View">${[
      ["all", "Whole map", "Every card at once"],
      ["focus", "Focus", "Only what the selected cards read from and feed"],
      ["matrix", "Matrix", "Which records stand behind which hypothesis and section"],
    ]
      .map(([view, label, title]) => `<button type="button" data-view="${view}" aria-pressed="${view === "all"}" title="${title}">${label}</button>`)
      .join("")}</div>`,
    `<div class="pf-find" role="search"><div class="pf-find-box">${ICON.search}<input id="pf-find-input" class="pf-find-input" type="text" role="combobox" aria-label="Find on the map" aria-expanded="false" aria-controls="pf-find-list" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="Find a record, a gap or a next step"><kbd class="pf-kbd" title="Press F to find">F</kbd><span class="pf-find-count" aria-live="polite"></span><button type="button" class="pf-find-clear" aria-label="Clear the search" hidden>${ICON.clear}</button></div>`,
    `<div class="pf-chips" role="group" aria-label="Show only">${chips.map((c) => `<button type="button" class="pf-fchip" data-filter="${c.key}" aria-pressed="false">${esc(c.label)} <b>${c.count}</b></button>`).join("")}</div>`,
    `<ul id="pf-find-list" class="pf-find-list" role="listbox" aria-label="Matches" hidden></ul></div></div>`,
    `</div>`,
    `<div class="pf-focus-bar" hidden><span class="pf-focus-what" aria-live="polite"></span><span class="pf-focus-chips"></span><button type="button" class="pf-focus-clear">Clear selection</button></div>`,
    `<div class="pf-map-canvas" data-kbd="1">`,
    drawMap(data),
    `</div>`,
    `<div class="pf-matrix not-content" role="region" aria-label="Correspondences" tabindex="-1" hidden></div>`,
    `<div class="pf-map-tools" role="toolbar" aria-label="Map view"><button type="button" data-act="in" aria-label="Zoom in">+</button><button type="button" data-act="out" aria-label="Zoom out">−</button><button type="button" data-act="fit">Fit all</button><button type="button" data-act="reset">Reset layout</button></div>`,
    `<aside class="pf-map-side" aria-label="Where the study stands">`,
    `<button type="button" class="pf-side-toggle" aria-expanded="true" aria-controls="pf-side-body">Where it stands</button>`,
    `<div class="pf-map-inspector" aria-live="polite"><p class="pf-aside">Hover or focus a card to see where it stands. Click it to open it in a new tab. Shift-click or Space selects it, several if you like; Focus then shows only what they read from and feed. Press F to find, Escape to clear. Drag a card to move it, drag the background to pan, scroll to zoom; the arrow keys walk along the lines.</p></div>`,
    `<div id="pf-side-body" class="pf-side-body">`,
    `<p class="pf-aside">A hypothesis stands at the earliest step of the research cycle that is not finished. This is read from the records and judges nothing.</p>`,
    ...stages.map((g) => group(g.st.label, g.items, g.st.key !== "done")),
    ...(unreported.length > 0 ? [group("Stage not reported", unreported, true)] : []),
    ...(papers.length > 0 ? [`<details class="pf-group" open><summary>Papers <span class="pf-count">${papers.length}</span></summary><ul>${papers.map(paperItem).join("")}</ul></details>`] : []),
    ...(posters.length > 0 ? [`<details class="pf-group" open><summary>Posters <span class="pf-count">${posters.length}</span></summary><ul>${posters.map(posterItem).join("")}</ul></details>`] : []),
    gapItems.length > 0
      ? `<details class="pf-group" open><summary>Gaps <span class="pf-count">${gapItems.length}</span></summary><ul>${gapItems.join("")}</ul></details>`
      : `<p class="pf-aside">No gaps are recorded.</p>`,
    `<details class="pf-group"><summary>Key</summary>${mapLegend(
      papers.length > 0,
      posters.length > 0,
      data.nodes.some((n) => n.column === "innovation"),
    )}</details>`,
    `</div>`,
    `</aside>`,
    `</div>`,
  ]
  return { id: "index", ...base, body: html.join("\n") }
}

// --- Sources --------------------------------------------------------------------------------------------------------------------------------

function sourcePage(ctx: Context, o: Obj<SourceData>): Page {
  const s = o.data
  const citedBy = ctx
    .of<HypothesisData>("hypothesis")
    .filter((h) => linkTargets(h, "basis").includes(o.id))
    .map((h) => h.id)
  const rows: [string, string][] = [
    ["Verified", s.verified ? `${badge(s.verified.status)} ${cell([s.verified.by, s.verified.date, s.verified.method].filter(Boolean).join(", "))}` : badge("unverified")],
    ["Link", s.url ? `<${s.url}>` : "-"],
    ["Accessed", cell(s.accessed ?? "-")],
    ["Stored copy", s.copy ? `${code(s.copy.file ?? "")} (sha256 ${code((s.copy.sha256 ?? "").slice(0, 12))})` : "link only"],
    ["License note", cell(s.license_note ?? "-")],
    ["Tags", cell(list(s.tags))],
  ]
  const title = s.csl?.title ?? o.id
  const head = recordHead(ctx, "source", o.id, {
    badges: [s.verified ? badge(s.verified.status) : badge("unverified"), s.status ? badge(s.status) : ""],
    facts: [
      ["Type", s.type ? esc(s.type) : undefined],
      ["Basis of", citedBy.length > 0 ? ctx.links(citedBy) : undefined],
    ],
  })
  return {
    id: pageId("source", o.id),
    title: `${o.id} ${title}`,
    label: `${o.id} ${clip(title, 60)}`,
    order: 0,
    body: `${head}\n\n${table(["Field", "Value"], rows)}`,
  }
}

// --- Decision rule, read against the data ---------------------------------------------------------------------------------------------------------

const STATE_TEXT = { met: "met", unmet: "not met", unknown: "not comparable", missing: "no data", ambiguous: "several rows" } as const

function testState(o: Observation): keyof typeof STATE_TEXT {
  if (o.state === "missing") return "missing"
  if (o.state === "ambiguous") return "ambiguous"
  return o.met === undefined ? "unknown" : o.met ? "met" : "unmet"
}

/** An inline link to a question with its title, as plain HTML for a place that is not Markdown (a test card). */
function questionAnchor(ctx: Context, id: string): string {
  const q = ctx.byId.get(id) as Obj<QuestionData> | undefined
  return q ? `${ctx.link(id)} ${esc(clip(q.data.title, 60))}` : `<code>${esc(id)}</code>`
}

/** The questions of a hypothesis, or all of them, as a table: what is asked, how, with which data and which products answer it. */
function questionTable(ctx: Context, questions: readonly Obj<QuestionData>[], withHypothesis: boolean): string {
  const answered = (q: Obj<QuestionData>) => {
    const products = ctx.answeredBy(q.id)
    return products.length === 0 ? "none yet" : products.map((p) => `${ctx.link(p.id)}${answersOf(p).length > 1 ? ` (joins ${answersOf(p).length} questions)` : ""}`).join(", ")
  }
  return table(
    ["Question", ...(withHypothesis ? ["Hypothesis"] : []), "Asks", "Approach", "Data", "Answered by"],
    questions.map((q) => [
      `${ctx.link(q.id)} ${cell(q.data.title)}`,
      ...(withHypothesis ? [ctx.links(linkTargets(q, "question-of"))] : []),
      cell(q.data.question ?? "-"),
      cell(q.data.approach ?? "-"),
      ctx.links(linkTargets(q, "data_needs")),
      answered(q),
    ]),
  )
}

/** The tests of the frozen rule, each with the value now in its product, and the way the rule combines them. The viewer reads each test alone; it never combines them into a verdict. */
async function ruleTests(ctx: Context, h: HypothesisData): Promise<string> {
  const rule = h.decision_rule
  const tests: RuleTest[] = rule?.tests ?? []
  if (tests.length === 0) return `Supported if ${code(JSON.stringify(rule?.support_if ?? null))}; refuted if ${code(JSON.stringify(rule?.refute_if ?? null))}.`
  const states = new Map<string, keyof typeof STATE_TEXT>()
  const rows = new Map<string, string>()
  for (const test of tests) {
    const observation = observe(test, (await ctx.table(test.product))?.rows)
    const state = testState(observation)
    states.set(test.id, state)
    const columnInfo = (ctx.byId.get(test.product) as Obj<ProductData> | undefined)?.data.envelope?.columns?.find((c) => c.name === test.field)
    const observed =
      observation.state === "observed"
        ? `<strong>${esc(formatValue(observation.value, columnInfo))}</strong>`
        : observation.state === "ambiguous"
          ? `${observation.rows} rows match`
          : esc(observation.reason)
    rows.set(
      test.id,
      `<div class="pf-test pf-test-${state}"><code class="pf-test-id">${esc(test.id)}</code><div class="pf-test-what">${test.question ? `<span class="pf-test-question">${questionAnchor(ctx, test.question)}</span>` : ""}<span class="pf-test-where">${ctx.link(test.product)} · ${esc(whereText(test))} · <code>${esc(checkText(test))}</code></span></div><div class="pf-test-gauge">${gauge(observation) ?? ""}</div><div class="pf-test-obs"><span class="pf-test-label">observed</span> ${observed} <span class="pf-badge pf-${state}">${STATE_TEXT[state]}</span></div></div>`,
    )
  }
  const spec = (value: unknown) => {
    const v = (value ?? {}) as { all?: string[]; any?: string[] }
    const mode = v.all ? "all" : v.any ? "any" : undefined
    return { mode, ids: v.all ?? v.any }
  }
  const combine = (name: string, value: unknown): string => {
    const { mode, ids } = spec(value)
    if (!mode || !ids) return `${name} <code>${esc(JSON.stringify(value ?? null))}</code>`
    return `${name} ${mode} of ${ids.map((id) => `<span class="pf-chip pf-${states.get(id) ?? "missing"}">${esc(id)}</span>`).join(" ")}`
  }
  // The tests are set in the groups the rule names, in the order it names them; a test the rule names twice is shown in the first group. Each group lists its tests; it does not add them up.
  const shown = new Set<string>()
  const group = (name: string, value: unknown, side: string): string => {
    const ids = (spec(value).ids ?? []).filter((id) => rows.has(id) && !shown.has(id))
    ids.forEach((id) => shown.add(id))
    return `<div class="pf-test-group" data-side="${side}"><p class="pf-test-group-head">${combine(name, value)}</p>${ids.map((id) => rows.get(id)).join("")}</div>`
  }
  const groups = [group("Supported if", rule?.support_if, "support"), group("Refuted if", rule?.refute_if, "refute")]
  const rest = tests.filter((t) => !shown.has(t.id))
  if (rest.length > 0) groups.push(`<div class="pf-test-group" data-side="other"><p class="pf-test-group-head">Other tests</p>${rest.map((t) => rows.get(t.id)).join("")}</div>`)
  return [
    `<div class="pf-tests not-content">${groups.join("")}</div>`,
    `<p class="pf-aside">Each test is read alone against the data now in its product, to show how far the observed value is from the threshold. The verdict above is the one recorded by ${esc(h.verdict?.judged_by ?? "its actor")}; the viewer does not combine tests into a verdict.</p>`,
  ].join("\n")
}

// --- Hypotheses -----------------------------------------------------------------------------------------------------------------------------

async function hypothesisPage(ctx: Context, o: Obj<HypothesisData>): Promise<Page> {
  const h = o.data
  const stage = ctx.model.stages.hypotheses.find((s) => s.id === o.id)
  const rule = h.decision_rule
  const out: string[] = []
  out.push(
    recordHead(ctx, "hypothesis", o.id, {
      badges: [badge(h.verdict?.status ?? "untested"), badge(h.lifecycle ?? "draft")],
      verdict: h.verdict?.status,
      stage: stage ? { key: stage.stage, skill: stage.skill, reason: stage.reason } : undefined,
      facts: [
        ["Assigned to", stage?.assignee ? esc(stage.assignee) : undefined],
        ["Due", stage?.due ? dueText(stage.due, ctx.today) : undefined],
        ["Registered", h.registered_at ? esc(h.registered_at) : undefined],
        ["Drafted by", h.drafted_by ? `${esc(h.drafted_by)}${h.drafted_at ? ` on ${esc(h.drafted_at)}` : ""}` : undefined],
      ],
    }),
    "",
  )
  if (h.statement) out.push(esc(h.statement), "")
  if (h.prediction) out.push(`**Prediction.** ${esc(h.prediction)}`, "")

  out.push("## Verdict", "")
  if (h.verdict) {
    out.push(`${badge(h.verdict.status)} judged by ${esc(h.verdict.judged_by ?? "unknown")}${h.verdict.judged_at ? ` on ${esc(h.verdict.judged_at)}` : ""}`, "")
    if (h.verdict.reasons) out.push(`> ${esc(h.verdict.reasons)}`, "")
    out.push(`Evidence: ${ctx.links(linkTargets(o, "evidence"))}`, "")
    const retired = retiredEvidence(ctx, o)
    if (retired.length > 0)
      out.push(
        note(
          "danger",
          "This verdict no longer stands.",
          `It cites ${ctx.links(retired)}, which ${retired.length === 1 ? "is" : "are"} retired. Judge the hypothesis again on products that are not retired (<code>E-EVIDENCE-RETIRED</code>).`,
        ),
        "",
      )
  } else out.push(`${badge("untested")} No verdict is recorded.`, "")

  const innovations = ctx.innovationsOf(o.id)
  const waiver = h.innovation_waiver
  if (innovations.length > 0 || waiver || ctx.node(o.id)?.stage?.key === "innovation") {
    out.push("## What is new", "")
    if (waiver) out.push(note("caution", "Researched without an established innovation.", `Waived by ${esc(waiver.by)} on ${esc(waiver.date)}: ${esc(waiver.reason)}`), "")
    if (innovations.length > 0)
      out.push(
        table(
          ["Innovation", "What is new", "Type", "Prior work", "Assessed"],
          innovations.map((i) => [
            `${ctx.link(i.id)} ${cell(i.data.title)}`,
            cell(i.data.statement || "-"),
            cell(i.data.type ?? "-"),
            ctx.links(linkTargets(i, "prior-work")),
            badge(i.data.assessment?.result ?? "not assessed"),
          ]),
        ),
        "",
      )
    else out.push("_No innovation is recorded._", "")
  }

  out.push("## Questions", "")
  const questions = ctx.questionsOf(o.id)
  if (questions.length > 0)
    out.push("The hypothesis is split into these questions. Each is answered by its own data and product; the decision rule below tests each one.", "", questionTable(ctx, questions, false), "")
  else out.push("_The hypothesis is not split into questions yet._", "")

  out.push("## Decision rule", "")
  if (rule) {
    out.push(
      `Version ${rule.version ?? "?"}, frozen ${esc(rule.frozen_at ?? "never")}${rule.frozen_by ? ` by ${esc(rule.frozen_by)}` : ""}${rule.frozen_sha256 ? ` (sha256 ${code(rule.frozen_sha256.slice(0, 12))})` : " — **not frozen**"}.`,
      "",
    )
    out.push(await ruleTests(ctx, h), "")
  } else out.push("_No decision rule is recorded._", "")

  out.push("## Basis", "")
  for (const b of h.basis ?? [])
    out.push(`- ${ctx.link(b.source)} · ${esc(b.role ?? "")}${b.locator ? ` · ${esc(b.locator)}` : ""}${b.claim ? `: ${esc(b.claim)}` : ""}${b.quote ? `\n  > ${esc(b.quote)}` : ""}`)
  if ((h.basis ?? []).length === 0) out.push("_None._")
  out.push("", "## Links", "")
  out.push(
    table(
      ["Relation", "Objects"],
      [
        ["Questions", ctx.links(questions.map((q) => q.id))],
        ["Products expected", ctx.links(linkTargets(o, "expects"))],
        ["Report slot", ctx.links(linkTargets(o, "report_slot"))],
      ],
    ),
    "",
  )

  if ((h.changes ?? []).length > 0)
    out.push(
      "## Changes",
      "",
      table(
        ["Date", "Change", "Why"],
        (h.changes ?? []).map((c) => [cell(c.date), cell(`${c.version ? `v${c.version}: ` : ""}${c.what ?? ""}`), cell(c.why)]),
      ),
      "",
    )
  return { id: pageId("hypothesis", o.id), title: `${o.id} ${h.title}`, label: `${o.id} ${clip(h.title, 60)}`, order: 0, body: out.join("\n") }
}

// --- Innovations ----------------------------------------------------------------------------------------------------------------------------

function innovationPage(ctx: Context, o: Obj<InnovationData>): Page {
  const i = o.data
  const out: string[] = []
  const parent = linkTargets(o, "innovation-of")[0]
  const assessment = i.assessment
  out.push(
    recordHead(ctx, "innovation", o.id, {
      badges: [badge(i.status ?? "active"), badge(i.type), badge(assessment?.result ?? "not assessed")],
      facts: [
        ["New in", parent ? ctx.link(parent) : undefined],
        ["Drafted by", i.drafted_by ? `${esc(i.drafted_by)}${i.drafted_at ? ` on ${esc(i.drafted_at)}` : ""}` : undefined],
        ["Superseded by", i.superseded_by ? ctx.link(i.superseded_by) : undefined],
      ],
    }),
    "",
  )
  if (i.statement) out.push(`**${esc(i.statement)}**`, "")

  out.push("## Has it been done?", "")
  if (assessment)
    out.push(
      `${badge(assessment.result)} judged by ${esc(assessment.by ?? "unknown")}${assessment.date ? ` on ${esc(assessment.date)}` : ""}`,
      "",
      ...(assessment.reasons ? [`> ${esc(assessment.reasons)}`, ""] : []),
    )
  else out.push("_Nobody has judged it yet._", "")

  out.push("## Prior work", "")
  if ((i.prior_work ?? []).length === 0) out.push("_No prior work is named._", "")
  else
    out.push(
      table(
        ["Source", "What it did", "What this does beyond it"],
        (i.prior_work ?? []).map((p) => [ctx.link(p.source), cell(p.done || "-"), cell(p.difference || "-")]),
      ),
      "",
    )

  out.push("## Searches", "")
  if ((i.search ?? []).length === 0) out.push("_No search is recorded._", "")
  else
    out.push(
      table(
        ["Where", "Query", "Date", "By", "Result"],
        (i.search ?? []).map((s) => [cell(s.where), cell(s.query), cell(s.date ?? "-"), cell(s.by ?? "-"), cell(s.result ?? "-")]),
      ),
      "",
    )
  return { id: pageId("innovation", o.id), title: `${o.id} ${i.title}`, label: `${o.id} ${clip(i.title, 60)}`, order: 0, body: out.join("\n") }
}

// --- Questions ------------------------------------------------------------------------------------------------------------------------------

function questionPage(ctx: Context, o: Obj<QuestionData>): Page {
  const q = o.data
  const out: string[] = []
  const parent = linkTargets(o, "question-of")[0]
  const hypothesis = parent ? (ctx.byId.get(parent) as Obj<HypothesisData> | undefined) : undefined
  out.push(
    recordHead(ctx, "question", o.id, {
      badges: [badge(q.status ?? "active")],
      facts: [
        ["Part of", parent ? `${ctx.link(parent)} ${hypothesis ? badge(hypothesis.data.verdict?.status ?? "untested") : ""}` : undefined],
        ["Drafted by", q.drafted_by ? `${esc(q.drafted_by)}${q.drafted_at ? ` on ${esc(q.drafted_at)}` : ""}` : undefined],
        ["Superseded by", q.superseded_by ? ctx.link(q.superseded_by) : undefined],
      ],
    }),
    "",
  )
  if (q.question) out.push(`**${esc(q.question)}**`, "")
  if (q.approach) out.push(`**Approach.** ${esc(q.approach)}`, "")

  const siblings = parent ? ctx.questionsOf(parent).filter((x) => x.id !== o.id) : []
  const products = ctx.answeredBy(o.id)
  out.push("## Where it sits", "")
  out.push(
    table(
      ["Relation", "Objects"],
      [
        ["Part of hypothesis", parent ? `${ctx.link(parent)} ${cell(hypothesis?.data.title ?? "")}` : "-"],
        ["Verdict of the hypothesis", hypothesis ? badge(hypothesis.data.verdict?.status ?? "untested") : "-"],
        ["Other questions of it", ctx.links(siblings.map((x) => x.id))],
        ["Needs data", ctx.links(linkTargets(o, "data_needs"))],
        ["Answered by", ctx.links(products.map((p) => p.id))],
      ],
    ),
    "",
  )

  const tests = (hypothesis?.data.decision_rule?.tests ?? []).filter((t) => t.question === o.id)
  out.push("## Tests of the decision rule", "")
  if (tests.length === 0) out.push("_No test of the decision rule reads this question._", "")
  else
    out.push(
      table(
        ["Test", "Product", "Reads", "Check"],
        tests.map((t) => [code(t.id), ctx.link(t.product), cell(`${whereText(t)}, ${t.field}`), code(checkText(t))]),
      ),
      "",
    )

  out.push("## Products", "")
  if (products.length === 0) out.push("_No product answers this question yet._", "")
  else {
    out.push(
      table(
        ["Product", "Title", "Also answers"],
        products.map((p) => [ctx.link(p.id), cell(p.data.envelope?.title ?? "-"), ctx.links(answersOf(p).filter((x) => x !== o.id))]),
      ),
      "",
    )
    if (products.some((p) => answersOf(p).length > 1)) out.push("A product that also answers another question joins the two answers; its page shows both.", "")
  }
  return { id: pageId("question", o.id), title: `${o.id} ${q.title}`, label: `${o.id} ${clip(q.title, 60)}`, order: 0, body: out.join("\n") }
}

// --- Data -----------------------------------------------------------------------------------------------------------------------------------

const PREVIEW_ROWS = 25

const numericText = (text: string) => text.trim() !== "" && Number.isFinite(Number(text))

/**
 * A CSV as a sortable table, cut after `limit` rows with a note that says so. A cell shows the value as its column declares and keeps the recorded value in `data-sort`.
 * Plain HTML without blank lines, so the Markdown processor passes it through.
 */
function csvTable(csv: string, limit: number, columns?: Column[]): string {
  const { header, rows } = parseCsv(csv)
  if (header.length === 0) return "_The file is empty._"
  const info = (name: string) => columns?.find((c) => c.name === name)
  const head = header.map((name) => `<th title="${esc(info(name)?.label ?? name)}">${esc(name)}</th>`).join("")
  const body = rows
    .slice(0, limit)
    .map(
      (r) =>
        `<tr>${header.map((name) => `<td${numericText(r[name] ?? "") ? ' class="pf-num"' : ""} data-sort="${esc(r[name] ?? "")}">${esc(formatValue(r[name] ?? "", info(name)))}</td>`).join("")}</tr>`,
    )
    .join("")
  const html = `<div class="pf-tablewrap pf-grid"><table class="pf-sortable"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`
  return rows.length > limit ? `${html}\n\n_Showing ${limit} of ${rows.length} rows._` : html
}

const VERIFY_LIMIT = 256 * 1024

/** The data file travels with the page, so the browser can hash it and compare with the sha256 the product recorded. Only small files are embedded. */
function verifyBlock(path: string, sha256: string | undefined, bytes: Buffer | undefined): string {
  if (!sha256 || !bytes || bytes.length > VERIFY_LIMIT) return ""
  return `<p class="pf-verify" data-verify-sha="${esc(sha256)}" data-verify-b64="${bytes.toString("base64")}">Recorded sha256 of <code>${esc(path)}</code> is <code>${esc(sha256.slice(0, 12))}…</code>; the file shown here <span class="pf-verify-result">is being checked…</span></p>`
}

/** Headings of included Markdown move down so they do not compete with the page's own. */
export const demote = (markdown: string) => markdown.replace(/^(#{1,5})(\s)/gm, "$1#$2")

async function datasetPage(ctx: Context, o: Obj<DatasetData>): Promise<Page> {
  const d = o.data
  const dir = posix.dirname(o.file)
  const out: string[] = []
  out.push(
    recordHead(ctx, "dataset", o.id, {
      badges: [d.status ? badge(d.status) : ""],
      facts: [
        ["Collected", d.collected_at ? `${esc(d.collected_at)}${d.collected_by ? ` by ${esc(d.collected_by)}` : ""}` : undefined],
        ["Needed by", ctx.neededBy(o.id).length > 0 ? ctx.links(ctx.neededBy(o.id).map((q) => q.id)) : undefined],
      ],
    }),
    "",
  )
  out.push(
    table(
      ["Field", "Value"],
      [
        ["Derived from", ctx.links(linkTargets(o, "derived_from"))],
        [
          "Source of",
          ctx.links(
            ctx
              .of<DatasetData>("dataset")
              .filter((x) => linkTargets(x, "derived_from").includes(o.id))
              .map((x) => x.id),
          ),
        ],
        ["Raw data", cell(d.raw ? `${d.raw.storage ?? "git"}${d.raw.readonly ? ", read-only" : ""}${d.raw.uri ? `, ${d.raw.uri}` : ""}` : "-")],
        ["Collect with", d.method?.collect ? code(d.method.collect) : "-"],
        ["Derived with", d.derive?.command ? code(d.derive.command) : "-"],
        ["Rules", ctx.refs(linkRefs(o, "derive-rules"))],
      ],
    ),
    "",
  )
  if (d.method?.params) out.push("## Parameters", "", json(d.method.params), "")
  if (d.method?.protocol) {
    const method = await ctx.read(posix.join(dir, d.method.protocol))
    if (method) out.push("## Method", "", demote(method.trim()), "")
  }

  out.push("## Manifest", "")
  const manifestText = d.manifest ? await ctx.read(posix.join(dir, d.manifest)) : undefined
  if (manifestText) {
    try {
      const manifest = JSON.parse(manifestText) as { dir_sha256?: string; files?: { path: string; sha256: string; bytes?: number }[] }
      const files = manifest.files ?? []
      out.push(`${files.length} files, directory hash ${code((manifest.dir_sha256 ?? "").slice(0, 16))}.`, "")
      out.push(
        table(
          ["File", "Bytes", "sha256"],
          files.slice(0, 50).map((f) => [code(f.path), String(f.bytes ?? "-"), code(f.sha256.slice(0, 12))]),
        ),
        "",
      )
      if (files.length > 50) out.push(`_Showing 50 of ${files.length} files._`, "")
    } catch {
      out.push("_The manifest cannot be read._", "")
    }
  } else out.push("_No manifest is recorded. Run `paperflow manifest` to write one._", "")

  for (const t of d.tables ?? []) {
    out.push(`## Table ${t.name}`, "", `${code(t.file)}${t.key?.length ? `, key ${t.key.map(code).join(", ")}` : ""}`, "")
    if (t.columns?.length)
      out.push(
        table(
          ["Column", "Type", "Role", "Unit"],
          t.columns.map((c) => [code(c.name), cell(c.type ?? "-"), cell(c.role ?? "-"), cell(c.unit ?? "-")]),
        ),
        "",
      )
    const csv = await ctx.read(posix.join(dir, t.file))
    out.push(csv === undefined ? "_The file was not found._" : csvTable(csv, PREVIEW_ROWS, t.columns), "")
  }
  return { id: pageId("dataset", o.id), title: `${o.id} ${d.title}`, label: `${o.id} ${clip(d.title, 60)}`, order: 0, body: out.join("\n") }
}

// --- Rules ----------------------------------------------------------------------------------------------------------------------------------

function rulePage(ctx: Context, o: Obj<RuleData>): Page {
  const r = o.data
  const usedBy = ctx
    .of<ProductData>("product")
    .filter((p) => linkTargets(p, "rules").includes(o.id))
    .map((p) => p.id)
  const out: string[] = [
    recordHead(ctx, "rule", o.id, {
      badges: [r.status ? badge(r.status) : ""],
      facts: [
        ["Version", esc(String(r.version ?? "?"))],
        ["Used by", ctx.links(usedBy)],
      ],
    }),
    "",
  ]
  out.push("## Definitions", "", json(r.definitions ?? {}), "", "## Parameters", "", json(r.params ?? {}), "")
  if ((r.cites ?? []).length > 0) out.push("## Cites", "", (r.cites ?? []).map((c) => `- ${ctx.link(c.source)} ${esc(c.role ?? "")}`).join("\n"), "")
  if ((r.changes ?? []).length > 0)
    out.push(
      "## Changes",
      "",
      table(
        ["Date", "Change", "Why"],
        (r.changes ?? []).map((c) => [cell(c.date), cell(`${c.version ? `v${c.version}: ` : ""}${c.what ?? ""}`), cell(c.why)]),
      ),
      "",
    )
  return { id: pageId("rule", o.id), title: o.id, label: o.id, order: 0, body: out.join("\n") }
}

// --- Products -------------------------------------------------------------------------------------------------------------------------------

const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif" }

/** The image output of a product: an SVG inline, a raster image as a data URI, so the page is complete without a second request. */
async function productImage(ctx: Context, o: Obj<ProductData>): Promise<string> {
  const envelope = o.data.envelope
  const output = envelope?.outputs?.find((x) => x.role === "image" || x.role === "chart")
  if (!envelope || !output) return ""
  const path = posix.join(posix.dirname(o.file), output.path)
  const extension = extname(output.path).toLowerCase()
  if (extension === ".svg") {
    const svg = await ctx.read(path)
    return svg
      ? `<figure class="pf-figure">${svg.replace(/^\s*<\?xml[^>]*\?>\s*/, "").replace(/\n\s*\n/g, "\n")}<figcaption>${esc(envelope.title)}</figcaption></figure>`
      : "_The image was not found._"
  }
  const mime = MIME[extension]
  const bytes = mime ? await ctx.readBuffer(path) : undefined
  if (!mime || !bytes) return `_The image ${code(output.path)} cannot be shown here._`
  return `<figure class="pf-figure"><img alt="${esc(envelope.title)}" src="data:${mime};base64,${bytes.toString("base64")}"><figcaption>${esc(envelope.title)}</figcaption></figure>`
}

async function productTable(ctx: Context, o: Obj<ProductData>, limit: number, verify = true): Promise<string> {
  const envelope = o.data.envelope
  const output = envelope?.outputs?.find((x) => x.role === "data")
  if (!envelope || !output) return "_This product has no data table._"
  const path = posix.join(posix.dirname(o.file), output.path)
  const bytes = await ctx.readBuffer(path)
  if (bytes === undefined) return "_The data file was not found._"
  const table = csvTable(bytes.toString("utf8"), limit, envelope.columns)
  return verify ? `${table}\n\n${verifyBlock(output.path, output.sha256, bytes)}` : table
}

/**
 * The charts of a product, drawn by Chart.js from its cells: the ones it declares in `charts`, else defaults for a table. `only` keeps one declared chart.
 */
async function productCharts(ctx: Context, o: Obj<ProductData>, only?: string, figure: typeof chartFigure = chartFigure): Promise<string> {
  const e = o.data.envelope
  if (!e?.columns) return ""
  const declared = (e.charts ?? []).filter((c) => only === undefined || c.id === only)
  if (declared.length === 0 && (only !== undefined || (e.kind ?? o.data.declared?.kind) !== "table")) return ""
  const rows = (await ctx.table(o.id))?.rows
  const charts = rows ? productChartData(declared, rows, e.columns, e.key) : []
  if (charts.length === 0) return ""
  return `<div class="pf-charts">${charts.map(figure).join("")}</div>`
}

/**
 * Notes that travel with a product wherever it is shown: not `ok`, stale, and its limits. Nothing is hidden: the warnings come first, in the warning tone,
 * and the other limits follow as a plain list, so a long list of limits does not bury the text of the page. `part` keeps the reliability note
 * (`status`) or the caveats (`limits`), so the page of the product can set its figures between them.
 */
function productNotes(ctx: Context, o: Obj<ProductData>, part?: "status" | "limits"): string {
  const e = o.data.envelope
  if (!e) return part === "limits" ? "" : note("caution", `${o.id} has not been built.`, "")
  const out: string[] = []
  const stale = ctx.staleReason(o.id)
  if (part !== "limits" && (e.status !== "ok" || stale)) {
    const reasons = [e.status !== "ok" ? `Status ${e.status}${e.status_note ? `: ${e.status_note}` : ""}` : "", stale ? `Stale: ${stale}` : ""].filter(Boolean).join(". ")
    out.push(note("caution", `${o.id} is not fully reliable.`, esc(reasons)))
  }
  const limits = part === "status" ? [] : (e.limits ?? [])
  const warnings = limits.filter((l) => l.severity === "warn")
  const others = limits.filter((l) => l.severity !== "warn")
  if (limits.length > 0) {
    const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`
    const head = [warnings.length > 0 ? count(warnings.length, "warning") : "", others.length > 0 ? count(others.length, "limit") : ""].filter(Boolean).join(" · ")
    const list = (items: typeof limits, kind: string) => (items.length === 0 ? "" : `<ul class="pf-caveats-${kind}">${items.map((l) => `<li>${esc(l.text)}</li>`).join("")}</ul>`)
    out.push(
      `<div class="pf-caveats not-content" role="note" aria-label="Caveats of ${esc(o.id)}"><p class="pf-caveats-head"><strong>Caveats of ${esc(o.id)}</strong> <span>${head}, as the product records them</span></p>${list(warnings, "warn")}${list(others, "limit")}</div>`,
    )
  }
  return out.join("\n\n")
}

async function productPage(ctx: Context, o: Obj<ProductData>): Promise<Page> {
  const e: ProductEnvelope | undefined = o.data.envelope
  const declared = o.data.declared
  const title = e?.title ?? o.id
  const out: string[] = []
  out.push(
    recordHead(ctx, "product", o.id, {
      badges: [badge(e?.status ?? "not built"), ctx.staleReason(o.id) ? badge("stale") : ""],
      facts: [
        ["Kind", (e?.kind ?? declared?.kind) ? esc(e?.kind ?? declared?.kind ?? "") : undefined],
        ["Built", e?.built_at ? `${esc(e.built_at)}${e.built_by ? ` by ${esc(e.built_by)}` : ""}` : undefined],
        ["Answers", answersOf(o).length > 0 ? ctx.links(answersOf(o)) : undefined],
      ],
    }),
    "",
  )
  if (e?.question) out.push(`**Question.** ${esc(e.question)}`, "")
  out.push(productNotes(ctx, o, "status"), "")
  // The figures come first: the analysis is read from them. Each chart sits beside the values it draws; the caveats, the questions and the
  // full table follow, so the text that qualifies a figure is one step below it, not a screen above it.
  const image = await productImage(ctx, o)
  const hasData = e?.outputs?.some((x) => x.role === "data") ?? false
  const charts = hasData ? await productCharts(ctx, o, undefined, chartCard) : ""
  if (image || charts) {
    out.push("## Figures", "")
    if (charts) out.push("Drawn by the viewer from the cells of the data table: each mark is a recorded value. Hover a mark to light its row, or a row to light its mark.", "")
    if (image) out.push(image, "")
    if (charts) out.push(charts, "")
  }
  const caveats = productNotes(ctx, o, "limits")
  if (caveats) out.push("## Caveats", "", caveats, "")
  const answers = answersOf(o)
  if (answers.length > 0) {
    out.push("## Questions answered", "")
    if (answers.length > 1) out.push(`This product joins the answers to ${answers.length} questions: each is answered by its own part of the data below.`, "")
    out.push(
      table(
        ["Question", "Asks", "Hypothesis"],
        answers.map((id) => {
          const q = ctx.byId.get(id) as Obj<QuestionData> | undefined
          return [`${ctx.link(id)} ${cell(q?.data.title ?? "")}`, cell(q?.data.question ?? "-"), q ? ctx.links(linkTargets(q, "question-of")) : "-"]
        }),
      ),
      "",
    )
  }
  out.push(...citedByVerdicts(ctx, o))
  if (hasData) out.push("## Data", "", "Every recorded row. Select a column header to sort.", "", await productTable(ctx, o, 100), "")
  out.push("## Lineage", "")
  out.push(
    table(
      ["Relation", "Objects"],
      [
        ["Answers", ctx.links(answers)],
        ["Built from", ctx.links(linkTargets(o, "inputs"))],
        ["Rules", ctx.refs(linkRefs(o, "rules"))],
        ["Tests", ctx.links(linkTargets(o, "tests"))],
        ["Code", e?.code?.path ? `${code(e.code.path)}${e.code.commit ? ` at ${code(e.code.commit.slice(0, 10))}` : ""}` : "-"],
      ],
    ),
    "",
  )
  if (e?.params && Object.keys(e.params).length > 0) out.push("## Parameters", "", json(e.params), "")
  if (e?.columns?.length)
    out.push(
      "## Columns",
      "",
      table(
        ["Column", "Label", "Type", "Role", "Unit", "Format"],
        e.columns.map((c) => [code(c.name), cell(c.label ?? "-"), cell(c.type ?? "-"), cell(c.role ?? "-"), cell(c.unit ?? "-"), cell(c.format ?? "-")]),
      ),
      "",
    )
  return { id: pageId("product", o.id), title: `${o.id} ${title}`, label: `${o.id} ${clip(title, 60)}`, order: 0, body: out.join("\n") }
}

/** The retired products an active hypothesis's verdict cites as evidence. Paperflow reports each as `E-EVIDENCE-RETIRED`: the verdict must be judged again. */
function retiredEvidence(ctx: Context, h: Obj<HypothesisData>): string[] {
  if (isRetired(h)) return []
  return linkTargets(h, "evidence").filter((id) => {
    const product = ctx.byId.get(id)
    return product?.kind === "product" && isRetired(product)
  })
}

/** The verdicts of active hypotheses that cite the product as evidence: the judgments that rest on it. */
function citedByVerdicts(ctx: Context, o: Obj<ProductData>): string[] {
  const citing = ctx.of<HypothesisData>("hypothesis").filter((h) => !isRetired(h) && h.data.verdict && linkTargets(h, "evidence").includes(o.id))
  const out = ["## Cited by verdicts", ""]
  if (citing.length === 0) return [...out, "No recorded verdict cites this product as evidence.", ""]
  if (isRetired(o)) out.push("This product is retired, so the verdicts below no longer stand: each hypothesis must be judged again (`E-EVIDENCE-RETIRED`).", "")
  out.push(
    table(
      ["Hypothesis", "Verdict", "Judged"],
      citing.map((h) => {
        const v = h.data.verdict
        return [`${ctx.link(h.id)} ${cell(h.data.title)}`, badge(v?.status), cell(`${v?.judged_by ?? "-"}${v?.judged_at ? `, ${v.judged_at}` : ""}`)]
      }),
    ),
    "",
  )
  return out
}

// --- Verdicts -------------------------------------------------------------------------------------------------------------------------------

function verdictsPage(ctx: Context): Page {
  const hypotheses = ctx.of<HypothesisData>("hypothesis").filter((h) => !isRetired(h))
  const out: string[] = ["Each verdict is a record written by the actor named beside it. Paperflow does not compute or judge verdicts.", ""]
  const fallen = hypotheses.filter((h) => retiredEvidence(ctx, h).length > 0)
  if (fallen.length > 0)
    out.push(
      note(
        "danger",
        `${fallen.length === 1 ? "1 verdict no longer stands" : `${fallen.length} verdicts no longer stand`}.`,
        `${ctx.links(fallen.map((h) => h.id))} ${fallen.length === 1 ? "cites" : "cite"} a retired product. Each must be judged again on products that are not retired (<code>E-EVIDENCE-RETIRED</code>).`,
      ),
      "",
    )
  out.push(
    table(
      ["Hypothesis", "Verdict", "Judged by", "Decision rule", "Evidence"],
      hypotheses.map((h) => {
        const rule = h.data.decision_rule
        const retired = new Set(retiredEvidence(ctx, h))
        const evidence = linkTargets(h, "evidence")
        return [
          `${ctx.link(h.id)} ${cell(h.data.title)}`,
          `${badge(h.data.verdict?.status ?? "untested")}${retired.size > 0 ? ` ${badge("judge again")}` : ""}`,
          cell(h.data.verdict ? `${h.data.verdict.judged_by ?? "-"}${h.data.verdict.judged_at ? `, ${h.data.verdict.judged_at}` : ""}` : "-"),
          rule ? `v${rule.version ?? "?"}, ${rule.frozen_sha256 ? `frozen ${cell(rule.frozen_at)}` : "not frozen"}` : "none",
          evidence.length > 0 ? evidence.map((id) => `${ctx.link(id)}${retired.has(id) ? ` ${badge("retired")}` : ""}`).join(", ") : "-",
        ]
      }),
    ),
    "",
  )
  for (const h of hypotheses) if (h.data.verdict?.reasons) out.push(`### ${h.id}`, "", `> ${esc(h.data.verdict.reasons)}`, "")
  return { id: "verdicts", title: "Verdicts", order: 0, body: out.join("\n") }
}

// --- Report ---------------------------------------------------------------------------------------------------------------------------------

const TOKEN = /\{\{cite:([^}\s]+)\}\}|\{\{cell:([^#}\s]+)#([^@}]*)@([^}]+)\}\}|\{\{literal:\s*([^}]*)\}\}/g

/** Attribute with the data of a popover. `public/viewer.js` shows it when the reader hovers or focuses the element. */
const pop = (info: { title: string; lines?: string[]; code?: string }) => `data-pop="${esc(JSON.stringify(info))}"`

/** Report prose: `{{cell:...}}` becomes the value read from the product, `{{cite:...}}` a link to the source. Both explain themselves on hover. */
export async function prose(ctx: Context, text: string, figures = ctx.figures, cites?: Map<string, number>): Promise<string> {
  const matches = [...text.matchAll(TOKEN)]
  let out = ""
  let last = 0
  for (const m of matches) {
    out += text.slice(last, m.index)
    last = m.index + m[0].length
    const [, cite, product, key, column, literal] = m
    if (cite !== undefined) out += citation(ctx, cite, cites)
    else if (product !== undefined) {
      const ref = `${product}#${key}@${column}`
      const recorded = (await ctx.table(product))?.byKey.get(key ?? "")?.[column ?? ""] ?? ""
      const p = ctx.byId.get(product) as Obj<ProductData> | undefined
      const columnInfo = p?.data.envelope?.columns?.find((c) => c.name === column)
      const shown = recorded === "" ? "?" : formatValue(recorded, columnInfo, { unit: false })
      figures.set(ref, { ref, recorded, shown })
      const lines = [
        `Recorded value: ${recorded === "" ? "none" : recorded}`,
        `Row ${key || "(single row)"}, column ${columnInfo?.label ?? column}`,
        `${product}: ${p?.data.envelope?.title ?? "not found"}`,
        `Status: ${p?.data.envelope?.status ?? "unknown"}${ctx.staleReason(product) ? ", stale" : ""}`,
      ]
      out += `<a class="pf-cell" href="${esc(p ? ctx.url(pageId("product", product)) : "#")}" ${pop({ title: ref, lines, code: `paperflow trace '${ref}'` })}>${esc(shown)}</a>`
    } else out += esc((literal ?? "").trim())
  }
  return out + text.slice(last)
}

/**
 * A citation: a link to the page of the source, with what the study records about it in the popover.
 * With `cites` (the full text of a paper) it is numbered in the order of first citation, `[1]`, and links to the entry in the list of references of that page.
 */
function citation(ctx: Context, id: string, cites?: Map<string, number>): string {
  const o = ctx.byId.get(id) as Obj<SourceData> | undefined
  if (!o) return code(id)
  const s = o.data
  const authors = (s.csl?.author ?? []).map((a) => a.family ?? a.given ?? "").filter(Boolean)
  const lines = [s.csl?.title ?? id, [s.type, s.csl?.issued?.["date-parts"]?.[0]?.[0], authors.slice(0, 3).join(", ")].filter(Boolean).join(" · "), `Verified: ${s.verified?.status ?? "no"}`].filter(
    Boolean,
  )
  if (cites) {
    if (!cites.has(id)) cites.set(id, cites.size + 1)
    return `<a class="pf-cite pf-cite-n" href="#ref-${slug(id)}" ${pop({ title: id, lines })}>[${cites.get(id)}]</a>`
  }
  return `<a class="pf-cite" href="${esc(ctx.url(pageId("source", id)))}" ${pop({ title: id, lines })}>${esc(id)}</a>`
}

/** The blocks of a report section in their order: its text, with numbers read from the product cells, and each product as a chart, a drawing or a table. Shared by the report and the full text of a paper. */
export async function reportBlocks(ctx: Context, s: Obj<SectionData>, figures = ctx.figures, cites?: Map<string, number>): Promise<string[]> {
  const out: string[] = []
  for (const block of s.data.blocks ?? []) {
    if (block.text) out.push(demote(await prose(ctx, ctx.model.report.text.get(block.text) ?? "", figures, cites)), "")
    else if (block.product) out.push(...(await productBlock(ctx, { product: block.product, as: block.as, chart: block.chart })))
  }
  return out
}

/**
 * One product placed in a text, as a chart, a drawing or a table, with its notes. The product is a bare ID of the attached study.
 * Shared by the blocks of a report section and the blocks after the own text of a paper section.
 */
export async function productBlock(ctx: Context, block: { product: string; as?: string; chart?: string }): Promise<string[]> {
  const product = ctx.byId.get(block.product) as Obj<ProductData> | undefined
  if (!product || product.kind !== "product") return [`_${esc(block.product)} does not exist._`, ""]
  const image = block.as === "image" || block.as === "chart"
  // A chart block draws the charts the product declares (or the one it names); a product with a drawn chart output and no declaration shows the drawing.
  const declared = block.as === "chart" && (product.data.envelope?.charts ?? []).length > 0 ? await productCharts(ctx, product, block.chart) : ""
  // The overview product is the study map of the home page; a second copy would repeat the element IDs of the SVG.
  if (product.data.envelope?.kind === "study-overview") return [`The study overview is drawn on the [map](${ctx.url("")}).`, ""]
  return [
    declared ||
      (block.chart ? `_${esc(product.id)} declares no chart ${esc(block.chart)}._` : "") ||
      (image ? await productImage(ctx, product) : `${await productTable(ctx, product, 100, false)}\n\n_${product.id}: ${esc(product.data.envelope?.title ?? "")}_ (${ctx.link(product.id)})`),
    "",
    productNotes(ctx, product),
    "",
  ]
}

async function reportPage(ctx: Context): Promise<Page> {
  const sections = ctx.of<SectionData>("section").filter((s) => !isRetired(s))
  const hypotheses = ctx.of<HypothesisData>("hypothesis")
  const out: string[] = ["Every number is read from the cell of a product (hover it to see which). Every citation links to a source.", ""]
  if (sections.length === 0) out.push("_The report has no sections yet._", "")
  for (const s of sections) {
    // The anchor is the one every link to a section names (`report/#r-1`); without it the heading would take an ID made of its whole title.
    out.push(`## ${s.id} ${esc(s.data.title)} {#${slug(s.id)}}`, "")
    if (s.data.written_by || s.data.written_at)
      out.push(`<p class="pf-aside">Written${s.data.written_by ? ` by ${esc(s.data.written_by)}` : ""}${s.data.written_at ? ` on ${esc(s.data.written_at)}` : ""}.</p>`, "")
    if (s.data.opening) out.push(`**${(await prose(ctx, s.data.opening)).trim()}**`, "")
    out.push(...(await reportBlocks(ctx, s)))
    const answered = linkTargets(s, "answers")
    if (answered.length > 0) {
      out.push("Hypotheses answered here, with their recorded verdicts:", "")
      for (const id of answered) {
        const h = hypotheses.find((x) => x.id === id)
        out.push(`- ${ctx.link(id)} ${esc(h?.data.title ?? "")}: ${badge(h?.data.verdict?.status ?? "untested")}${h?.data.verdict?.judged_by ? ` judged by ${esc(h.data.verdict.judged_by)}` : ""}`)
      }
      out.push("")
    }
  }
  if (ctx.figures.size > 0) {
    out.push("## Numbers in the report", "", "Each number with the cell it was read from. Run the command to see the chain behind it: product, data, rule, hypothesis and source.", "")
    out.push(
      table(
        ["Cell", "Shown as", "Recorded value", "Trace it"],
        [...ctx.figures.values()].sort((a, b) => (a.ref < b.ref ? -1 : 1)).map((f) => [code(f.ref), cell(f.shown), cell(f.recorded), code(`paperflow trace '${f.ref}'`)]),
      ),
      "",
    )
  }
  return { id: "report", title: ctx.model.report.title ?? "Report", order: 0, body: out.join("\n") }
}

// --- Presentation ---------------------------------------------------------------------------------------------------------------------------

/**
 * The last stage of the research cycle: the study introduced on one page, arranged from its records alone. It covers what `paperflow readme`
 * writes (the counts and every hypothesis, question, dataset, product, rule, source and report section) and adds the answer of each hypothesis
 * as the report gives it, with its numbers read from the product cells. It keeps those numbers to itself, so they do not join the table of
 * numbers of the report. Whether to accept a warning or to publish stays the person's decision: the page states the facts.
 */
async function presentationPage(ctx: Context): Promise<Page> {
  const { model } = ctx
  const figures: Context["figures"] = new Map()
  const byId = <T extends { id: string }>(objects: T[]) => [...objects].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const hypotheses = byId(ctx.of<HypothesisData>("hypothesis").filter((h) => !isRetired(h)))
  const sections = byId(ctx.of<SectionData>("section").filter((s) => !isRetired(s)))
  const products = byId(ctx.of<ProductData>("product"))
  const errors = model.issues.filter((i) => i.severity === "error").length
  const warnings = model.issues.length - errors
  const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  const written = (s: Obj<SectionData>) => Boolean(s.data.opening) && (s.data.blocks ?? []).length > 0
  const answering = (h: string) => sections.filter((s) => linkTargets(s, "answers").includes(h))
  /** Report prose on one line, for a list item or a table cell. */
  const inline = async (text: string) => (await prose(ctx, text, figures)).replace(/\s+/g, " ").trim()

  const out: string[] = [
    `An introduction to the study, arranged from its records. Every number is read from a product cell and every verdict is the one recorded; the viewer judges nothing. \`paperflow readme\` writes the same records to \`README.md\`.`,
    "",
  ]
  if (model.info.purpose) out.push(`**${esc(model.info.purpose)}**`, "")
  out.push(
    `<p class="pf-counts">Study <code>${esc(model.info.name)}</code>${model.info.language ? `, language <code>${esc(model.info.language)}</code>` : ""}: ${count(ctx.of("source").length, "source")}, ${count(hypotheses.length, "hypothesis", "hypotheses")}, ${ctx.of("innovation").length > 0 ? `${count(ctx.of("innovation").length, "innovation")}, ` : ""}${count(ctx.of("question").length, "question")}, ${count(ctx.of("dataset").length, "dataset")}, ${count(ctx.of("rule").length, "rule")}, ${count(products.length, "product")}, ${count(sections.length, "report section")}. The <a href="${esc(ctx.url(""))}">map</a> draws how they relate.</p>`,
    "",
  )

  // One row per hypothesis, then each answer of the report once: a section often answers several hypotheses.
  out.push("## Findings", "")
  if (hypotheses.length === 0) out.push("_The study has no hypothesis yet._", "")
  else
    out.push(
      table(
        ["Hypothesis", "Recorded verdict", "Answered in"],
        hypotheses.map((h) => {
          const v = h.data.verdict
          const answers = answering(h.id).filter(written)
          return [
            `${ctx.link(h.id)} ${cell(h.data.title)}`,
            `${badge(v?.status ?? "untested")}${v?.judged_by ? ` ${cell(`by ${v.judged_by}${v.judged_at ? `, ${v.judged_at}` : ""}`)}` : ""}`,
            answers.length > 0 ? ctx.links(answers.map((s) => s.id)) : "not yet",
          ]
        }),
      ),
      "",
    )
  for (const s of sections.filter(written))
    out.push(
      `**${await inline(s.data.opening ?? "")}** ${ctx.link(s.id)} ${esc(s.data.title)}${linkTargets(s, "answers").length > 0 ? `, answering ${ctx.links(linkTargets(s, "answers"))}` : ""}.`,
      "",
    )

  out.push("## Hypotheses", "")
  if (hypotheses.length === 0) out.push("_None yet._", "")
  for (const h of hypotheses) {
    const rule = h.data.decision_rule
    const questions = ctx.questionsOf(h.id)
    out.push(`### ${h.id} ${esc(h.data.title)}`, "")
    if (h.data.statement) out.push(esc(h.data.statement).replace(/\s+/g, " ").trim(), "")
    const innovations = ctx.innovationsOf(h.id)
    const waiver = h.data.innovation_waiver
    const facts = [
      innovations.length > 0 ? `What is new: ${innovations.map((i) => `${ctx.link(i.id)} ${esc(i.data.title)}`).join(", ")}.` : "",
      waiver ? `Researched without an established innovation: ${esc(waiver.reason).replace(/\s+/g, " ")}` : "",
      questions.length > 0 ? `Split into ${questions.map((q) => `${ctx.link(q.id)} ${esc(q.data.title)}`).join(", ")}.` : "Not split into questions yet.",
      rule ? `Decision rule v${rule.version ?? "?"}, ${rule.frozen_sha256 ? `frozen ${esc(rule.frozen_at ?? "")}`.trim() : "not frozen"}.` : "No decision rule yet.",
      linkTargets(h, "evidence").length > 0 ? `Evidence: ${ctx.links(linkTargets(h, "evidence"))}.` : "",
      linkTargets(h, "basis").length > 0 ? `Basis: ${ctx.links(linkTargets(h, "basis"))}.` : "",
    ].filter(Boolean)
    out.push(facts.join(" "), "")
  }

  out.push("## How it was tested", "", "### Questions", "", questionTable(ctx, byId(ctx.of<QuestionData>("question")), true), "")
  out.push(
    "### Data",
    "",
    table(
      ["Dataset", "Status", "Needed by", "Derived from", "Rules"],
      byId(ctx.of<DatasetData>("dataset")).map((d) => [
        `${ctx.link(d.id)} ${cell(d.data.title)}`,
        cell(d.data.status ?? "-"),
        ctx.links(ctx.neededBy(d.id).map((q) => q.id)),
        ctx.links(linkTargets(d, "derived_from")),
        ctx.refs(linkRefs(d, "derive-rules")),
      ]),
    ),
    "",
  )
  out.push(
    "### Products",
    "",
    table(
      ["Product", "Kind", "Status", "Inputs", "Answers", "Tests"],
      products.map((p) => [
        `${ctx.link(p.id)} ${cell(p.data.envelope?.title ?? "")}`,
        cell(p.data.envelope?.kind ?? p.data.declared?.kind ?? "-"),
        `${badge(p.data.envelope?.status ?? p.data.declared?.status ?? "not_computed")}${ctx.staleReason(p.id) ? ` ${badge("stale")}` : ""}`,
        ctx.links(linkTargets(p, "inputs")),
        ctx.links(answersOf(p)),
        ctx.links(linkTargets(p, "tests")),
      ]),
    ),
    "",
  )
  out.push(
    "### Rules",
    "",
    table(
      ["Rule", "Version", "Used by"],
      byId(ctx.of<RuleData>("rule")).map((r) => [ctx.link(r.id), cell(String(r.data.version ?? "?")), ctx.links(products.filter((p) => linkTargets(p, "rules").includes(r.id)).map((p) => p.id))]),
    ),
    "",
  )

  out.push(
    "## Sources",
    "",
    table(
      ["Source", "Type", "Verified", "Basis of"],
      byId(ctx.of<SourceData>("source")).map((s) => [
        `${ctx.link(s.id)} ${cell(s.data.csl?.title ?? "")}`,
        cell(s.data.type ?? "-"),
        badge(s.data.verified?.status ?? "unverified"),
        ctx.links(hypotheses.filter((h) => linkTargets(h, "basis").includes(s.id)).map((h) => h.id)),
      ]),
    ),
    "",
  )

  out.push(
    "## Report sections",
    "",
    `The full text is on the [Report](${ctx.url("report")}) page.`,
    "",
    table(
      ["Section", "Answers", "Uses", "Written"],
      sections.map((s) => [
        `${ctx.link(s.id)} ${cell(s.data.title)}`,
        ctx.links(linkTargets(s, "answers")),
        ctx.links(linkTargets(s, "uses")),
        written(s) ? cell([s.data.written_by, s.data.written_at].filter(Boolean).join(", ") || "yes") : "not yet",
      ]),
    ),
    "",
  )

  const judged = hypotheses.filter((h) => h.data.verdict).length
  const reported = hypotheses.filter((h) => answering(h.id).some(written)).length
  out.push(
    "## Before it is presented",
    "",
    `What the records and \`paperflow validate\` and \`verify\` say now. Which warnings to accept, and whether to publish, is the person's decision. The issues are listed on the [Overview](${ctx.url("overview")}).`,
    "",
    table(
      ["Check", "State"],
      [
        ["Validation", `${badge(errors === 0 ? "valid" : "invalid")} ${count(errors, "error")}, ${count(warnings, "warning")}`],
        ["Recorded hashes", `${badge(model.verify.ok ? "hashes ok" : "hash mismatch")} ${model.verify.checked} checked`],
        ["Products", `${badge(model.stale.length === 0 ? "none stale" : "stale")} ${count(model.stale.length, "stale product")}`],
        ["Verdicts", `${judged} of ${count(hypotheses.length, "hypothesis", "hypotheses")} judged`],
        ["Report", `${reported} of ${count(hypotheses.length, "hypothesis", "hypotheses")} answered by a written section`],
      ],
    ),
    "",
  )
  return { id: "presentation", title: model.info.title, label: "Presentation", description: model.info.purpose, order: 0, body: out.join("\n") }
}

// --- Section indexes ------------------------------------------------------------------------------------------------------------------------

function indexPage(ctx: Context, dir: string, label: string, kind: Kind, children: Page[]): Page {
  if (kind === "question" && children.length > 0) {
    const questions = [...ctx.of<QuestionData>("question")].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    return {
      id: `${dir}/index`,
      title: label,
      label: `All ${label.toLowerCase()}`,
      order: 0,
      body: ["A hypothesis is split into questions. Each question has its own approach and data, and a product can answer one or several of them.", "", questionTable(ctx, questions, true)].join("\n"),
    }
  }
  const titles = new Map(ctx.of<{ title?: string }>(kind).map((o) => [pageId(kind, o.id), o.data.title]))
  const body =
    children.length === 0
      ? `_No ${label.toLowerCase()} yet. This list updates when the study changes._`
      : table(
          ["Object", "Title"],
          children.map((p) => [`[${p.label?.split(" ")[0] ?? p.title}](${ctx.url(p.id)})`, cell(titles.get(p.id) ?? p.title)]),
        )
  return { id: `${dir}/index`, title: label, label: `All ${label.toLowerCase()}`, order: 0, body }
}

// --- Team and schedule ----------------------------------------------------------------------------------------------------------------------

/** The state of the team and the schedule when the CLI could not give them: an older CLI has no `schedule` command. The rest of the site still shows. */
function unscheduled(ctx: Context, what: string): string {
  const reason = esc(ctx.model.scheduleProblem ?? "The schedule is not available.").replace(/\n/g, "<br>")
  return note("caution", `${what} cannot be shown.`, `${reason} The team and the schedule need a Paperflow CLI with the <code>schedule</code> command.`)
}

/** The team: its members, the period each was in it, the stages assigned to each and the stages each finished, linked to their hypotheses. */
function teamPage(ctx: Context): Page {
  const schedule = ctx.model.schedule
  const stageOf = (r: ScheduleRow) => `${ctx.link(r.hypothesis)} ${esc(stageName(r.stage))}`
  const body = ((): string => {
    if (!schedule) return unscheduled(ctx, "The team")
    const team = schedule.team
    if (!team && schedule.teamError) return note("caution", "The team file cannot be read.", `${esc(schedule.teamError)}. Until it is fixed, actors and assignees are not checked against the team.`)
    if (!team)
      return note(
        "note",
        "No team is recorded.",
        "Every study has a team, and every actor it records is a member: add a <code>TEAM.yaml</code> to the study, or name a shared team file with <code>team:</code> in <code>STUDY.yaml</code> (<code>paperflow validate</code> reports <code>E-NO-TEAM</code> until then). The schedule still shows the stages and their dates.",
      )

    const out: string[] = [
      `<p class="pf-status">Team ${team.name ? `<strong>${esc(team.name)}</strong> ` : ""}read from ${code(team.file)}, ${team.members.length} ${team.members.length === 1 ? "member" : "members"}.</p>`,
      "",
    ]
    const rows = schedule.rows
    out.push(
      table(
        ["ID", "Name", "Role", "Period", "Assigned stages", "Finished stages"],
        team.members.map((m) => {
          const assigned = rows.filter((r) => r.assignee === m.id)
          const finished = rows.filter((r) => r.finishedBy.includes(m.id))
          return [
            code(m.id),
            cell(m.name ?? "-"),
            cell(m.role ?? "-"),
            cell(`${m.from} to ${m.to ?? "now"}`),
            assigned.length > 0
              ? assigned
                  .map((r) => {
                    const late = dateState({ finished: r.state === "finished", due: r.due, finishedAt: r.finishedAt }, ctx.today)
                    return `${stageOf(r)}, ${cell(`${r.start ?? "?"} to ${r.due ?? "?"}`)} ${badge(r.state)}${late ? ` ${badge(late)}` : ""}`
                  })
                  .join("<br>")
              : "-",
            finished.length > 0 ? finished.map((r) => `${stageOf(r)} on ${cell(r.finishedAt ?? "?")}`).join("<br>") : "-",
          ]
        }),
      ),
      "",
    )
    const known = new Set(team.members.map((m) => m.id))
    const outside = [...new Set(rows.flatMap((r) => [r.assignee ?? "", ...r.finishedBy]))].filter((id) => id !== "" && !known.has(id)).sort()
    if (outside.length > 0) out.push(`<p class="pf-aside">Not in the team, but named in the schedule: ${outside.map((id) => code(id)).join(", ")}.</p>`, "")
    return out.join("\n")
  })()
  return { id: "team", title: "Team", label: "Team", order: 0, body }
}

/** The schedule: the stages of each hypothesis with the plan and the recorded work, a timeline of them, and the timing badge of each stage. */
function schedulePage(ctx: Context): Page {
  const schedule = ctx.model.schedule
  if (!schedule) return { id: "schedule", title: "Schedule", label: "Schedule", order: 0, body: unscheduled(ctx, "The schedule") }
  const out: string[] = [
    `The stages of each hypothesis, in order, with the dates and people the plan sets and the work the study records. The timing badges are read against today (${esc(ctx.today)}): a stage is <em>overdue</em> when it is not finished and its due date has passed, <em>late</em> when it was finished after its due date, and <em>on time</em> when it was finished by it. The Paperflow CLI does not judge this.`,
    "",
  ]
  const svg = timeline(schedule.rows, ctx.today)
  // The drawing is one line, so the Markdown processor leaves it alone.
  out.push(svg ? `<div class="pf-timeline-wrap">${svg}</div>` : "_No stage has a person or a date yet. A stage is planned with `paperflow assign`._", "")

  const groups = new Map<string, ScheduleRow[]>()
  for (const r of schedule.rows) groups.set(r.hypothesis, [...(groups.get(r.hypothesis) ?? []), r])
  if (groups.size === 0) out.push("_No hypothesis is active yet._", "")
  for (const [id, rows] of groups) {
    out.push(`## ${ctx.link(id)} ${esc(rows[0]!.title)}`, "")
    out.push(
      table(
        ["Stage", "Assignee", "Planned start", "Due", "Started", "State", "Finished by", "Finished on", "Timing"],
        rows.map((r) => {
          const timing = dateState({ finished: r.state === "finished", due: r.due, finishedAt: r.finishedAt }, ctx.today)
          return [
            cell(stageName(r.stage)),
            cell(`${r.assignee ?? "-"}${r.note ? ` (${r.note})` : ""}`),
            cell(r.start ?? "-"),
            cell(r.due ?? "-"),
            cell(r.started ?? "-"),
            badge(r.state),
            cell(r.finishedBy.length > 0 ? r.finishedBy.join(", ") : "-"),
            cell(r.finishedAt ?? "-"),
            timing ? badge(timing) : "-",
          ]
        }),
      ),
      "",
    )
  }
  return { id: "schedule", title: "Schedule", label: "Schedule", order: 0, body: out.join("\n") }
}

// --- Entry point ----------------------------------------------------------------------------------------------------------------------------

/** Every page of the site for the state of the mounted study. The sidebar order is the order of `order`: the index of a section first, then its objects by ID. `today` is the local day of the render. */
export async function buildPages(state: StudyState, base = "/", today = localDate(new Date())): Promise<Page[]> {
  if (state.state === "empty") return messagePage("No study attached", "caution", state.message)
  if (state.state === "error")
    return messagePage("The study cannot be read", "danger", `${state.message}${state.issues?.length ? `\n\n${state.issues.map((i) => `- ${i.code}: ${esc(i.message)}`).join("\n")}` : ""}`)

  const ctx = new Context(state.model, base, today)
  const pages: Page[] = [mapPage(ctx), overview(ctx), teamPage(ctx), schedulePage(ctx)]
  const sortById = <T>(objects: Obj<T>[]) => [...objects].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  for (const section of SECTIONS) {
    const children: Page[] = []
    if (section.kind === "source") for (const o of sortById(ctx.of<SourceData>("source"))) children.push(sourcePage(ctx, o))
    if (section.kind === "hypothesis") for (const o of sortById(ctx.of<HypothesisData>("hypothesis"))) children.push(await hypothesisPage(ctx, o))
    if (section.kind === "innovation") for (const o of sortById(ctx.of<InnovationData>("innovation"))) children.push(innovationPage(ctx, o))
    if (section.kind === "question") for (const o of sortById(ctx.of<QuestionData>("question"))) children.push(questionPage(ctx, o))
    if (section.kind === "dataset") for (const o of sortById(ctx.of<DatasetData>("dataset"))) children.push(await datasetPage(ctx, o))
    if (section.kind === "rule") for (const o of sortById(ctx.of<RuleData>("rule"))) children.push(rulePage(ctx, o))
    if (section.kind === "product") for (const o of sortById(ctx.of<ProductData>("product"))) children.push(await productPage(ctx, o))
    children.forEach((p, i) => (p.order = i + 1))
    pages.push(indexPage(ctx, section.dir, section.label, section.kind, children), ...children)
  }
  pages.push(verdictsPage(ctx), await reportPage(ctx), await presentationPage(ctx))
  // After the report, which owns the table of numbers of the report: a paper keeps its own figures.
  pages.push(...(await paperPages(ctx)))
  pages.push(...posterPages(ctx))
  pages.push(outputsPage(ctx))
  return pages
}
