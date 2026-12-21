import type { DatasetData, HypothesisData, Issue, Obj, ProductData, SectionData, SourceData, StageEntry } from "../study/types.ts"

// The nodes and edges of the study map, read from the records by the viewer. Nothing is written back to the study.
// Five columns from left to right: sources, hypotheses, data, products and the report (see map.ts, which draws them).
// Progress and gaps are only what the records and the Paperflow CLI report: the stage of a hypothesis, validation issues, stale or unfinished products.

export type Column = "source" | "hypothesis" | "dataset" | "product" | "section"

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
  /** The earliest unfinished stage of a hypothesis, as the CLI reports it (`rule`, `data`, `products`, `verdict`, `report`, `done`), with its next skill and the reason. */
  stage?: { key: string; skill: string; reason: string }
  gaps: Gap[]
  href: string
}

export interface GraphEdge {
  from: string
  to: string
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
  const add = (node: GraphNode) => {
    nodes.push(node)
    ids.add(node.id)
  }

  for (const o of of<SourceData>("source"))
    add({ id: o.id, column: "source", title: o.data.csl?.title ?? o.id, info: `${o.data.type ?? "source"} · ${o.data.verified?.status ?? "unverified"}`, gaps: gapsOf(o.id), href: input.href("source", o.id) })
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
  const datasets = of<DatasetData>("dataset")
  for (const o of datasets)
    add({ id: o.id, column: "dataset", title: o.data.title, info: o.data.derive?.rules?.length ? `rules ${o.data.derive.rules.join(", ")}` : undefined, gaps: gapsOf(o.id), href: input.href("dataset", o.id) })
  const products = of<ProductData>("product").filter((o) => (o.data.envelope?.kind ?? o.data.declared?.kind) !== "study-overview")
  for (const o of products) {
    const e = o.data.envelope
    add({
      id: o.id,
      column: "product",
      title: e?.title ?? o.id,
      info: `${e?.kind ?? o.data.declared?.kind ?? "product"} · ${e?.status ?? "not built"}`,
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

  function link(from: string, to: string) {
    edges.set(`${from}\0${to}`, { from, to })
  }
  for (const h of hypotheses) {
    for (const b of h.data.basis ?? []) link(b.source, h.id)
    for (const d of h.data.data_needs ?? []) link(h.id, d)
  }
  for (const d of datasets) for (const h of d.data.serves ?? []) link(h, d.id)
  for (const p of products) {
    for (const i of p.data.declared?.inputs ?? []) link(i, p.id)
    for (const i of p.data.envelope?.inputs ?? []) link(i.ref, p.id)
  }

  return {
    title: input.title,
    nodes,
    edges: [...edges.values()].filter((e) => ids.has(e.from) && ids.has(e.to)).sort((a, b) => cmp(a.from, b.from) || cmp(a.to, b.to)),
  }
}
