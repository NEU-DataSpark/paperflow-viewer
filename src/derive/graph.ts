import { isRetired, linkRefs, linkTargets, refText } from "../study/metamodel.ts"
import type { DatasetData, HypothesisData, InnovationData, Issue, Obj, PaperModel, PosterBlock, PosterModel, ProductData, QuestionData, SectionData, SourceData, StageEntry } from "../study/types.ts"

// The nodes and edges of the study map, read from the records by the viewer. Nothing is written back to the study.
// Six columns from left to right: sources, hypotheses, questions, data, products and the report (see map.ts, which draws them). A study that records innovations has a column for them
// between the sources and the hypotheses: what is known, what is new, what is claimed.
// A hypothesis leads to its questions, a question to the data it needs, data to the data it is derived from and to the products built from it. A product that answers a question
// is joined to that question by an `answers` edge, so a product that answers several questions visibly joins them.
// A paper is not a seventh column of the lineage. It is a separate document that draws on the study, so it is a block of its own to the right of the report (see map.ts): one card for the paper and one for each of its sections.
// A section is joined to the report section it takes and to the objects it answers or uses, by edges that the map draws only while one end is lit.
// A poster draws on the study in the same way, in a block of its own under the papers: one card, joined to the hypotheses, products and sources it shows or cites.
// Only direct steps are drawn: an edge that a longer path already says is left out (see `directEdges`). The facts of a card still name every reference the record declares.
// Progress and gaps are only what the records and the Paperflow CLI report: the stage of a hypothesis, validation issues, stale or unfinished products.

export type Column = "source" | "innovation" | "hypothesis" | "question" | "dataset" | "product" | "section" | "paper" | "paper_section" | "poster"

/** How serious the gaps of a node are, as the records label them: `bad` for an error or a hash mismatch, `warn` for any other gap, `clear` when none is recorded. */
export type Tone = "bad" | "warn" | "clear"

/** Something the records say is missing or wrong for one object. */
export interface Gap {
  /** Short, for the face of a node. */
  label: string
  /** Full sentence, for the inspector. */
  detail: string
}

export interface GraphNode {
  id: string
  column: Column
  /** What the card shows as its ID, when the ID of the node has to be told apart from another paper's (`PS-1`). */
  tag?: string
  /** For a paper and its sections: the slug of the paper, which groups them in the block. */
  paper?: string
  /** For a poster: its slug. */
  poster?: string
  title: string
  /** One short line at the bottom of the node. */
  info?: string
  /** Recorded verdict of a hypothesis. */
  verdict?: string
  stale?: boolean
  /** For a question: the question itself, as the study words it. */
  text?: string
  /** For a question: how it will be answered. */
  approach?: string
  /** Relations the inspector spells out, for example what a question needs and which products answer it. */
  facts?: { label: string; value: string }[]
  /** The earliest unfinished stage of a hypothesis, as the CLI reports it (`questions`, `rule`, `data`, `products`, `verdict`, `report`, `done`), with its next skill and the reason, and the assignee and due date the plan sets for it. */
  stage?: { key: string; skill: string; reason: string; assignee?: string; due?: string; innovation?: boolean }
  gaps: Gap[]
  tone: Tone
  /** For a hypothesis: how many questions, data and products lie downstream of it. Counted from the edges, nothing else. */
  counts?: { questions: number; data: number; products: number }
  /** Ids of the nodes this one is read from and of the nodes read from it, in the order of the map. */
  up: string[]
  down: string[]
  /** One more line for a close look: the first gap of the node, or what a question's approach is. */
  extra?: string
  href: string
}

export interface GraphEdge {
  from: string
  to: string
  /** `answers` joins a question to a product that answers it; `paper` joins a study object to a section of a paper that draws on it, `poster` to a poster that does; the other edges are lineage. */
  rel?: "answers" | "paper" | "poster"
}

export interface GraphData {
  title: string
  nodes: GraphNode[]
  edges: GraphEdge[]
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export interface GraphInput {
  title: string
  objects: readonly Obj[]
  stale: readonly { id: string; reason?: string }[]
  /** The stage of each hypothesis, from `paperflow status`. */
  stages?: readonly StageEntry[]
  /** `validate` issues and `verify` issues; each one that names an object becomes a gap of that object. */
  issues?: readonly Issue[]
  hashIssues?: readonly Issue[]
  /** Page of an object, as a link. */
  href: (kind: Column, id: string) => string
  /** The papers that draw on the study, and the page of a paper or of one of its sections. */
  papers?: readonly PaperModel[]
  paperHref?: (paper: PaperModel, section?: string) => string
  /** The posters that draw on the study, and the page of one. */
  posters?: readonly PosterModel[]
  posterHref?: (poster: PosterModel) => string
}

/**
 * The transitive reduction: drops each edge whose target can still be reached from its source without it. The cycle of a study runs one way, so the shortcuts across its steps only hide it.
 * Edges are tested one at a time against those still there, so what reaches what never changes, even when the records hold a loop.
 */
function directEdges(edges: GraphEdge[]): GraphEdge[] {
  const next = new Map<string, Set<string>>()
  for (const e of edges) next.set(e.from, (next.get(e.from) ?? new Set<string>()).add(e.to))
  const reaches = (from: string, to: string) => {
    const seen = new Set([from])
    const queue = [from]
    for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
      for (const n of next.get(id) ?? []) {
        if (n === to) return true
        if (seen.has(n)) continue
        seen.add(n)
        queue.push(n)
      }
    }
    return false
  }
  return edges.filter((e) => {
    next.get(e.from)!.delete(e.to)
    if (reaches(e.from, e.to)) return false
    next.get(e.from)!.add(e.to)
    return true
  })
}

const gapOf = (i: Issue): Gap => ({ label: i.severity === "error" ? "error" : "warning", detail: `${i.code}: ${i.message}` })

/** The hypotheses the blocks of a poster panel name, rows included. Its products and sources are listed by `poster status` itself. */
const hypothesisRefs = (blocks: readonly PosterBlock[]): string[] => blocks.flatMap((b) => (b.type === "row" ? hypothesisRefs(b.blocks) : b.type === "hypotheses" ? b.items.map((i) => i.ref) : []))

/** Reads the nodes and edges out of the records of a study. A reference to an object that does not exist draws no edge. */
export function graphData(input: GraphInput): GraphData {
  const of = <T>(kind: string) => (input.objects.filter((o) => o.kind === kind) as unknown as Obj<T>[]).sort((a, b) => cmp(a.id, b.id))
  const stale = new Map(input.stale.map((s) => [s.id, s.reason]))
  const stages = new Map((input.stages ?? []).map((s) => [s.id, s]))
  const gapsOf = (id: string, own: Gap[] = []): Gap[] => {
    const issues = [...(input.issues ?? [])].filter((i) => i.id === id).sort((a, b) => Number(b.severity === "error") - Number(a.severity === "error"))
    const hashes = (input.hashIssues ?? []).filter((i) => i.id === id)
    return [
      ...own,
      ...issues.map((i) => ({ label: i.severity === "error" ? "error" : "warning", detail: `${i.code}: ${i.message}` })),
      ...hashes.map((i) => ({ label: "hash mismatch", detail: `${i.code}: ${i.message}` })),
    ]
  }
  /** Section IDs (`PS-1`) by the papers that have them: when two papers have the same one, the node IDs carry the paper. */
  const paperSectionIds = new Map<string, Set<string>>()
  for (const paper of input.papers ?? []) for (const s of paper.sections) paperSectionIds.set(s.id, (paperSectionIds.get(s.id) ?? new Set<string>()).add(paper.slug))
  const nodes: GraphNode[] = []
  const edges = new Map<string, GraphEdge>()
  const ids = new Set<string>()
  const add = (node: Omit<GraphNode, "tone" | "up" | "down">) => {
    nodes.push({ ...node, tone: "clear", up: [], down: [] })
    ids.add(node.id)
  }

  for (const o of of<SourceData>("source"))
    add({
      id: o.id,
      column: "source",
      title: o.data.csl?.title ?? o.id,
      info: `${o.data.type ?? "source"} · ${o.data.verified?.status ?? "unverified"}`,
      gaps: gapsOf(o.id),
      href: input.href("source", o.id),
    })
  const hypotheses = of<HypothesisData>("hypothesis").filter((o) => !isRetired(o))
  const innovations = of<InnovationData>("innovation").filter((o) => !isRetired(o))
  for (const o of innovations) {
    const prior = linkTargets(o, "prior-work").sort(cmp)
    const assessed = o.data.assessment?.result.replace(/_/g, " ") ?? "not assessed"
    add({
      id: o.id,
      column: "innovation",
      title: o.data.title,
      text: o.data.statement,
      info: `${o.data.type ?? "innovation"} · ${assessed}`,
      facts: [
        { label: "New in", value: linkTargets(o, "innovation-of")[0] ?? "-" },
        { label: "Prior work", value: prior.length > 0 ? prior.join(", ") : "none named" },
        { label: "Assessed", value: assessed },
      ],
      gaps: gapsOf(o.id),
      href: input.href("innovation", o.id),
    })
  }
  for (const o of hypotheses) {
    const stage = stages.get(o.id)
    // The stage track shows the innovation step only for research that has it: studies recorded before innovations keep their six steps.
    const innovation = stage?.stage === "innovation" || o.data.innovation_waiver !== undefined || innovations.some((i) => linkTargets(i, "innovation-of").includes(o.id))
    add({
      id: o.id,
      column: "hypothesis",
      title: o.data.title,
      verdict: o.data.verdict?.status ?? "untested",
      stage: stage
        ? {
            key: stage.stage,
            skill: stage.skill,
            reason: stage.reason,
            ...(stage.assignee === undefined ? {} : { assignee: stage.assignee }),
            ...(stage.due === undefined ? {} : { due: stage.due }),
            ...(innovation ? { innovation } : {}),
          }
        : undefined,
      gaps: gapsOf(o.id),
      href: input.href("hypothesis", o.id),
    })
  }
  const products = of<ProductData>("product").filter((o) => (o.data.envelope?.kind ?? o.data.declared?.kind) !== "study-overview")
  const answersOf = (p: Obj<ProductData>) => linkTargets(p, "answers").sort(cmp)
  const questions = of<QuestionData>("question").filter((o) => !isRetired(o))
  const questionIds = new Set(questions.map((q) => q.id))
  for (const o of questions) {
    const needs = linkTargets(o, "data_needs").sort(cmp)
    const answeredBy = products.filter((p) => answersOf(p).includes(o.id)).map((p) => p.id)
    add({
      id: o.id,
      column: "question",
      title: o.data.title,
      text: o.data.question,
      approach: o.data.approach,
      info: `data ${needs.length > 0 ? needs.join(", ") : "none"} · ${answeredBy.length > 0 ? `answered by ${answeredBy.join(", ")}` : "no product"}`,
      facts: [
        { label: "Part of", value: linkTargets(o, "question-of")[0] ?? "-" },
        { label: "Needs data", value: needs.length > 0 ? needs.join(", ") : "none yet" },
        { label: "Answered by", value: answeredBy.length > 0 ? answeredBy.join(", ") : "no product yet" },
      ],
      gaps: gapsOf(o.id),
      href: input.href("question", o.id),
    })
  }
  const datasets = of<DatasetData>("dataset")
  for (const o of datasets) {
    const rules = linkRefs(o, "derive-rules").map(refText)
    add({
      id: o.id,
      column: "dataset",
      title: o.data.title,
      info: rules.length > 0 ? `rules ${rules.join(", ")}` : undefined,
      gaps: gapsOf(o.id),
      href: input.href("dataset", o.id),
    })
  }
  for (const o of products) {
    const e = o.data.envelope
    const answers = answersOf(o)
    add({
      id: o.id,
      column: "product",
      title: e?.title ?? o.id,
      info: `${e?.kind ?? o.data.declared?.kind ?? "product"} · ${e?.status ?? "not built"}`,
      facts: answers.length > 0 ? [{ label: answers.length > 1 ? "Joins the answers to" : "Answers", value: answers.join(", ") }] : undefined,
      stale: stale.has(o.id),
      gaps: gapsOf(o.id, [
        ...(e ? [] : [{ label: "not built", detail: "The product is declared but has no recorded build." }]),
        ...(e && e.status !== "ok" ? [{ label: e.status ?? "unfinished", detail: `Status is ${e.status ?? "not recorded"}${e.status_note ? `: ${e.status_note}` : "."}` }] : []),
        ...(stale.has(o.id) ? [{ label: "stale", detail: stale.get(o.id) ?? "An input changed after the product was built." }] : []),
      ]),
      href: input.href("product", o.id),
    })
  }
  const sections = of<SectionData>("section").filter((o) => !isRetired(o))
  const verdictOf = new Map(hypotheses.map((h) => [h.id, h.data.verdict?.status ?? "untested"]))
  for (const o of sections) {
    const answers = [...new Set([...linkTargets(o, "answers"), ...hypotheses.filter((h) => linkTargets(h, "report_slot").includes(o.id)).map((h) => h.id)])].sort(cmp)
    const counts = new Map<string, number>()
    for (const id of answers) counts.set(verdictOf.get(id) ?? "untested", (counts.get(verdictOf.get(id) ?? "untested") ?? 0) + 1)
    const info = [...counts.entries()]
      .sort(([a], [b]) => cmp(a, b))
      .map(([status, n]) => `${n} ${status}`)
      .join(" · ")
    add({ id: o.id, column: "section", title: o.data.title, info: info || undefined, gaps: gapsOf(o.id), href: input.href("section", o.id) })
    for (const p of linkTargets(o, "uses")) link(p, o.id)
  }

  for (const paper of input.papers ?? []) addPaper(paper)
  for (const poster of input.posters ?? []) addPoster(poster)

  /** The papers: a card for the paper, a card for each section, and an edge from every study object a section draws on. */
  function addPaper(paper: PaperModel) {
    const href = input.paperHref ?? (() => "#")
    const sectionIds = new Set(paper.sections.map((s) => s.id))
    // When any section ID of this paper is also one of another paper, every section of it carries the paper, so the IDs of one paper look alike.
    const prefixed = paper.sections.some((s) => (paperSectionIds.get(s.id)?.size ?? 0) > 1)
    const keyOf = (id: string) => (prefixed ? `${paper.slug}/${id}` : id)
    /** Issues the validation names for a section, or whose message says it was found in one. Everything else belongs to the paper. */
    const sectionOf = (i: Issue) => (i.id && sectionIds.has(i.id) ? i.id : /\bin (PS-\d+(?:\.\d+)*)\b/.exec(i.message)?.[1])
    const issues = [...paper.issues].sort((a, b) => Number(b.severity === "error") - Number(a.severity === "error"))
    const pending = paper.reviews.filter((r) => r.disposition === "pending").length
    const written = paper.sections.filter((s) => s.written).length
    const snapshot = paper.snapshot ? `${paper.snapshot}${paper.changedSinceSnapshot.length > 0 ? `, ${paper.changedSinceSnapshot.length} changed since` : ", no change since"}` : "no snapshot yet"
    const mounted = paper.mounted.length > 0 ? paper.mounted.join(", ") : "none"
    const refs = (items: readonly string[]) => (items.length > 0 ? items.join(", ") : "none")

    add({
      id: `paper:${paper.slug}`,
      column: "paper",
      tag: paper.name,
      paper: paper.slug,
      title: paper.title,
      info: `${written} of ${paper.sections.length} sections written · ${paper.snapshot ?? "no snapshot"}`,
      text: paper.claim,
      facts: [
        { label: "Venue", value: paper.venue ?? "not set" },
        { label: "Draws on", value: paper.mounted.length > 0 ? `this study (as ${mounted})${Object.keys(paper.studies).length > paper.mounted.length ? " and others" : ""}` : "other studies only" },
        { label: "Scope", value: `${paper.selected.length} selected, ${paper.excluded.length} excluded` },
        { label: "Snapshot", value: snapshot },
        { label: "Reviews", value: paper.reviews.length === 0 ? "none yet" : `${paper.reviews.length}, ${pending} pending` },
      ],
      gaps: [
        ...issues.filter((i) => sectionOf(i) === undefined).map(gapOf),
        ...(pending > 0 ? [{ label: "reviews pending", detail: `${pending} review ${pending === 1 ? "comment is" : "comments are"} still pending.` }] : []),
      ],
      href: href(paper),
    })
    for (const s of paper.sections) {
      const id = keyOf(s.id)
      const own = s.content === "own" ? "own text" : s.content === "override" ? `own text for ${s.from ?? "a report section"}` : `${s.from ?? "a report section"} as it is`
      add({
        id,
        column: "paper_section",
        tag: s.id,
        paper: paper.slug,
        title: s.title,
        info: `${s.kind} · ${own}`,
        facts: [
          { label: "Kind", value: s.kind },
          { label: "Text", value: own },
          { label: "Answers", value: refs(s.answers) },
          { label: "Uses", value: refs(s.uses) },
        ],
        gaps: [
          ...(s.written ? [] : [{ label: "not written", detail: `${s.id} has no text yet.` }]),
          ...(s.changed ? [{ label: "changed", detail: `The text or what it draws on changed since snapshot ${paper.snapshot ?? "the last one"}.` }] : []),
          ...issues.filter((i) => sectionOf(i) === s.id).map(gapOf),
        ],
        href: href(paper, s.id),
      })
      for (const ref of [s.from, ...s.answers, ...s.uses]) drawsOn(ref, paper.mounted, id, "paper")
    }
  }

  /** A poster: one card, and an edge from every study object it shows or cites. */
  function addPoster(poster: PosterModel) {
    const { status } = poster
    const header = status.poster
    const id = `poster:${poster.slug}`
    const unique = (refs: string[]) => [...new Set(refs)].sort(cmp)
    const hypothesisList = unique(status.panels.flatMap((p) => hypothesisRefs(p.blocks)))
    const productList = unique(status.products.map((p) => p.ref))
    const sourceList = unique(status.sources.map((s) => s.ref))
    const changed = status.changedSinceSnapshot ?? []
    const list = (items: readonly string[]) => (items.length > 0 ? items.join(", ") : "none")
    add({
      id,
      column: "poster",
      tag: header.name,
      poster: poster.slug,
      // The title is shown as written, without the backticks that keep a name with digits out of the number rule.
      title: header.title.replaceAll("`", ""),
      info: `${status.panels.length} ${status.panels.length === 1 ? "panel" : "panels"} · ${status.snapshot ?? "no snapshot"}`,
      text: header.subtitle,
      facts: [
        { label: "Event", value: header.event ?? "not set" },
        {
          label: "Draws on",
          value: poster.mounted.length > 0 ? `this study (as ${poster.mounted.join(", ")})${status.studies.length > poster.mounted.length ? " and others" : ""}` : "other studies only",
        },
        { label: "Hypotheses", value: list(hypothesisList) },
        { label: "Products", value: list(productList) },
        { label: "Sources", value: list(sourceList) },
        { label: "Snapshot", value: status.snapshot ? `${status.snapshot}${changed.length > 0 ? `, ${changed.length} changed since` : ", no change since"}` : "no snapshot yet" },
      ],
      gaps: [
        ...status.notOk.map((p) => ({ label: p.state, detail: `${p.ref} ${p.message}` })),
        ...(changed.length > 0 ? [{ label: "changed", detail: `Changed since snapshot ${status.snapshot ?? "the last one"}: ${changed.join(", ")}.` }] : []),
        ...[...poster.issues].sort((a, b) => Number(b.severity === "error") - Number(a.severity === "error")).map(gapOf),
      ],
      href: input.posterHref?.(poster) ?? "#",
    })
    for (const ref of [...hypothesisList, ...productList, ...sourceList]) drawsOn(ref, poster.mounted, id, "poster")
  }

  /** `alias:ID` of the mounted study is an object of this study. Another alias is a study that is not attached, so there is nothing to join. */
  function drawsOn(ref: string | undefined, mounted: readonly string[], to: string, rel: "paper" | "poster") {
    const colon = ref?.indexOf(":") ?? -1
    if (ref && colon > 0 && mounted.includes(ref.slice(0, colon))) link(ref.slice(colon + 1), to, rel)
  }

  function link(from: string, to: string, rel?: "answers" | "paper" | "poster") {
    edges.set(`${from}\0${to}`, rel ? { from, to, rel } : { from, to })
  }
  for (const h of hypotheses) {
    for (const s of linkTargets(h, "basis")) link(s, h.id)
    for (const q of linkTargets(h, "rule-question")) if (questionIds.has(q)) link(h.id, q)
  }
  for (const i of innovations) {
    for (const s of linkTargets(i, "prior-work")) link(s, i.id)
    for (const h of linkTargets(i, "innovation-of")) link(i.id, h)
  }
  for (const q of questions) {
    for (const h of linkTargets(q, "question-of")) link(h, q.id)
    for (const d of linkTargets(q, "data_needs")) link(q.id, d)
  }
  for (const d of datasets) for (const parent of linkTargets(d, "derived_from")) link(parent, d.id)
  for (const p of products) {
    for (const i of linkTargets(p, "inputs")) link(i, p.id)
    for (const q of answersOf(p)) link(q, p.id, "answers")
  }

  const kept = directEdges([...edges.values()].filter((e) => ids.has(e.from) && ids.has(e.to)).sort((a, b) => cmp(a.from, b.from) || cmp(a.to, b.to)))
  const byId = new Map(nodes.map((n) => [n.id, n]))
  for (const e of kept) {
    byId.get(e.from)!.down.push(e.to)
    byId.get(e.to)!.up.push(e.from)
  }
  for (const n of nodes) {
    n.tone = n.gaps.length === 0 ? "clear" : n.gaps.some((g) => g.label === "error" || g.label === "hash mismatch") ? "bad" : "warn"
    n.extra = n.gaps[0]?.detail ?? (n.column === "question" ? n.approach : undefined)
    if (n.column !== "hypothesis") continue
    const seen = new Set([n.id])
    const queue = [n.id]
    for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
      for (const next of byId.get(id)!.down) {
        if (seen.has(next)) continue
        seen.add(next)
        queue.push(next)
      }
    }
    const count = (column: Column) => [...seen].filter((id) => byId.get(id)!.column === column).length
    n.counts = { questions: count("question"), data: count("dataset"), products: count("product") }
  }
  return { title: input.title, nodes, edges: kept }
}
