import type { DatasetData, HypothesisData, Issue, Obj, ProductData, QuestionData, SectionData, SourceData, StageEntry } from "../study/types.ts"

// The nodes and edges of the study map, read from the records by the viewer. Nothing is written back to the study.
// Six columns from left to right: sources, hypotheses, questions, data, products and the report (see map.ts, which draws them).
// A hypothesis leads to its questions, a question to the data it needs, data to the data it is derived from and to the products built from it. A product that answers a question
// is joined to that question by an `answers` edge, so a product that answers several questions visibly joins them.
// Progress and gaps are only what the records and the Paperflow CLI report: the stage of a hypothesis, validation issues, stale or unfinished products.

export type Column = "source" | "hypothesis" | "question" | "dataset" | "product" | "section"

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
  /** The earliest unfinished stage of a hypothesis, as the CLI reports it (`questions`, `rule`, `data`, `products`, `verdict`, `report`, `done`), with its next skill and the reason. */
  stage?: { key: string; skill: string; reason: string }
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
  /** `answers` joins a question to a product that answers it; the other edges are lineage. */
  rel?: "answers"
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
}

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
  const hypotheses = of<HypothesisData>("hypothesis").filter((o) => o.data.lifecycle !== "retired")
  for (const o of hypotheses) {
    const stage = stages.get(o.id)
    add({
      id: o.id,
      column: "hypothesis",
      title: o.data.title,
      verdict: o.data.verdict?.status ?? "untested",
      stage: stage ? { key: stage.stage, skill: stage.skill, reason: stage.reason } : undefined,
      gaps: gapsOf(o.id),
      href: input.href("hypothesis", o.id),
    })
  }
  const products = of<ProductData>("product").filter((o) => (o.data.envelope?.kind ?? o.data.declared?.kind) !== "study-overview")
  const answersOf = (p: Obj<ProductData>) => [...new Set([...(p.data.declared?.answers ?? []), ...(p.data.envelope?.answers ?? [])])].sort(cmp)
  const questions = of<QuestionData>("question").filter((o) => o.data.status !== "retired")
  const questionIds = new Set(questions.map((q) => q.id))
  for (const o of questions) {
    const needs = [...(o.data.data_needs ?? [])].sort(cmp)
    const answeredBy = products.filter((p) => answersOf(p).includes(o.id)).map((p) => p.id)
    add({
      id: o.id,
      column: "question",
      title: o.data.title,
      text: o.data.question,
      approach: o.data.approach,
      info: `data ${needs.length > 0 ? needs.join(", ") : "none"} · ${answeredBy.length > 0 ? `answered by ${answeredBy.join(", ")}` : "no product"}`,
      facts: [
        { label: "Part of", value: o.data.hypothesis ?? "-" },
        { label: "Needs data", value: needs.length > 0 ? needs.join(", ") : "none yet" },
        { label: "Answered by", value: answeredBy.length > 0 ? answeredBy.join(", ") : "no product yet" },
      ],
      gaps: gapsOf(o.id),
      href: input.href("question", o.id),
    })
  }
  const datasets = of<DatasetData>("dataset")
  for (const o of datasets)
    add({
      id: o.id,
      column: "dataset",
      title: o.data.title,
      info: o.data.derive?.rules?.length ? `rules ${o.data.derive.rules.join(", ")}` : undefined,
      gaps: gapsOf(o.id),
      href: input.href("dataset", o.id),
    })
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
  const sections = of<SectionData>("section").filter((o) => o.data.status !== "retired")
  const verdictOf = new Map(hypotheses.map((h) => [h.id, h.data.verdict?.status ?? "untested"]))
  for (const o of sections) {
    const answers = [...new Set([...(o.data.answers ?? []), ...hypotheses.filter((h) => h.data.report_slot === o.id).map((h) => h.id)])].sort(cmp)
    const counts = new Map<string, number>()
    for (const id of answers) counts.set(verdictOf.get(id) ?? "untested", (counts.get(verdictOf.get(id) ?? "untested") ?? 0) + 1)
    const info = [...counts.entries()]
      .sort(([a], [b]) => cmp(a, b))
      .map(([status, n]) => `${n} ${status}`)
      .join(" · ")
    add({ id: o.id, column: "section", title: o.data.title, info: info || undefined, gaps: gapsOf(o.id), href: input.href("section", o.id) })
    for (const p of new Set([...(o.data.uses ?? []), ...(o.data.blocks ?? []).flatMap((b) => (b.product ? [b.product] : []))])) link(p, o.id)
  }

  function link(from: string, to: string, rel?: "answers") {
    edges.set(`${from}\0${to}`, rel ? { from, to, rel } : { from, to })
  }
  for (const h of hypotheses) {
    for (const b of h.data.basis ?? []) link(b.source, h.id)
    for (const q of h.data.decision_rule?.questions ?? []) if (questionIds.has(q)) link(h.id, q)
  }
  for (const q of questions) {
    if (q.data.hypothesis) link(q.data.hypothesis, q.id)
    for (const d of q.data.data_needs ?? []) link(q.id, d)
  }
  for (const d of datasets) for (const parent of d.data.derived_from ?? []) link(parent, d.id)
  for (const p of products) {
    for (const i of p.data.declared?.inputs ?? []) link(i, p.id)
    for (const i of p.data.envelope?.inputs ?? []) link(i.ref, p.id)
    for (const q of answersOf(p)) link(q, p.id, "answers")
  }

  const kept = [...edges.values()].filter((e) => ids.has(e.from) && ids.has(e.to)).sort((a, b) => cmp(a.from, b.from) || cmp(a.to, b.to))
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
