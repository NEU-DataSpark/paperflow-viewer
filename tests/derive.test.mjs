import assert from "node:assert/strict"
import { test } from "node:test"

import { barCharts } from "../src/derive/charts.ts"
import { graphData } from "../src/derive/graph.ts"
import { drawMap, layout } from "../src/derive/map.ts"
import { compare, gauge, observe } from "../src/derive/rules.ts"
import { wrapText } from "../src/derive/text.ts"

const objects = [
  { id: "S-001", kind: "source", file: "", data: { csl: { title: "Source" }, type: "web" } },
  {
    id: "H-001",
    kind: "hypothesis",
    file: "",
    data: { title: "Hyp", basis: [{ source: "S-001" }, { source: "S-404" }], decision_rule: { questions: ["Q-001", "Q-002"] }, verdict: { status: "supported" } },
  },
  { id: "Q-001", kind: "question", file: "", data: { title: "First", question: "How often?", approach: "Count it.", hypothesis: "H-001", status: "active", data_needs: ["D-001"] } },
  { id: "Q-002", kind: "question", file: "", data: { title: "Second", question: "How large?", hypothesis: "H-001", status: "active", data_needs: ["D-002", "D-404"] } },
  { id: "Q-003", kind: "question", file: "", data: { title: "Retired", hypothesis: "H-001", status: "retired" } },
  { id: "D-001", kind: "dataset", file: "", data: { title: "Data" } },
  { id: "D-002", kind: "dataset", file: "", data: { title: "Derived data", derived_from: ["D-001"] } },
  { id: "P-001", kind: "product", file: "", data: { declared: { inputs: ["D-001", "D-002"], answers: ["Q-001", "Q-002"], kind: "table" }, envelope: { title: "Prod", kind: "table", status: "ok" } } },
  { id: "P-002", kind: "product", file: "", data: { declared: { kind: "study-overview" }, envelope: { title: "Overview", kind: "study-overview" } } },
  { id: "R-1", kind: "section", file: "", data: { title: "Results", answers: ["H-001"], uses: ["P-001"] } },
]
const input = {
  title: "T",
  objects,
  stale: [{ id: "P-001", reason: "D-001 changed" }],
  stages: [{ id: "H-001", title: "Hyp", stage: "products", skill: "paperflow-product", reason: "no product yet" }],
  issues: [{ code: "W-UNVERIFIED", severity: "warning", id: "S-001", message: "not verified" }],
  href: (kind, id) => `/${kind}/${id}/`,
}

await test("the graph is read from the records; a missing object draws no edge and an overview product is left out", () => {
  const data = graphData(input)
  assert.deepEqual(
    data.nodes.map((n) => n.id),
    ["S-001", "H-001", "Q-001", "Q-002", "D-001", "D-002", "P-001", "R-1"],
  )
  assert.deepEqual(
    data.edges.map((e) => `${e.from}>${e.to}${e.rel ? ` (${e.rel})` : ""}`),
    ["D-001>D-002", "D-001>P-001", "D-002>P-001", "H-001>Q-001", "H-001>Q-002", "P-001>R-1", "Q-001>D-001", "Q-001>P-001 (answers)", "Q-002>D-002", "Q-002>P-001 (answers)", "S-001>H-001"],
  )
  assert.equal(data.nodes.find((n) => n.id === "R-1").info, "1 supported")
  assert.equal(data.nodes.find((n) => n.id === "P-001").stale, true)
})

await test("a question sits between its hypothesis and its data, says what it needs, and a retired one is left out", () => {
  const data = graphData(input)
  const q = data.nodes.find((n) => n.id === "Q-001")
  assert.equal(q.column, "question")
  assert.equal(q.text, "How often?")
  assert.equal(q.approach, "Count it.")
  assert.deepEqual(q.facts, [
    { label: "Part of", value: "H-001" },
    { label: "Needs data", value: "D-001" },
    { label: "Answered by", value: "P-001" },
  ])
  assert.ok(!data.nodes.some((n) => n.id === "Q-003"))
  assert.ok(!data.edges.some((e) => e.to === "Q-003" || e.from === "Q-003"))
})

await test("a product that answers several questions says so, and its edges join them", () => {
  const data = graphData(input)
  assert.deepEqual(data.nodes.find((n) => n.id === "P-001").facts, [{ label: "Joins the answers to", value: "Q-001, Q-002" }])
  assert.deepEqual(
    data.edges.filter((e) => e.rel === "answers").map((e) => `${e.from}>${e.to}`),
    ["Q-001>P-001", "Q-002>P-001"],
  )
  const svg = drawMap(data)
  assert.match(svg, /class="pf-edge pf-edge-answers" data-from="Q-001" data-to="P-001" data-rel="answers"/)
  assert.match(svg, /class="pf-edge" data-from="D-001" data-to="D-002"/)
})

await test("progress and gaps are only what the records and the CLI say", () => {
  const data = graphData(input)
  const h = data.nodes.find((n) => n.id === "H-001")
  assert.deepEqual(h.stage, { key: "products", skill: "paperflow-product", reason: "no product yet" })
  assert.deepEqual(data.nodes.find((n) => n.id === "S-001").gaps, [{ label: "warning", detail: "W-UNVERIFIED: not verified" }])
  assert.deepEqual(data.nodes.find((n) => n.id === "P-001").gaps, [{ label: "stale", detail: "D-001 changed" }])
  assert.deepEqual(data.nodes.find((n) => n.id === "D-001").gaps, [])
  const none = graphData({ ...input, stages: undefined, issues: undefined })
  assert.equal(none.nodes.find((n) => n.id === "H-001").stage, undefined, "a stage the CLI did not report is not invented")
})

await test("the map draws every node as a link that opens in a new tab, with the stage track on hypotheses only", () => {
  const svg = drawMap(graphData(input))
  assert.equal((svg.match(/<a class="pf-node/g) ?? []).length, 8)
  assert.equal((svg.match(/target="_blank" rel="noopener"/g) ?? []).length, 8)
  assert.equal((svg.match(/class="pf-seg pf-seg-done"/g) ?? []).length, 3)
  assert.equal((svg.match(/class="pf-seg pf-seg-now"/g) ?? []).length, 1)
  assert.equal((svg.match(/class="pf-seg pf-seg-todo"/g) ?? []).length, 3)
  assert.match(svg, />QUESTIONS</)
  assert.match(svg, /Next: paperflow-product/)
  assert.ok(!/\n\s*\n/.test(svg), "a blank line would end the HTML block")
})

await test("a card says how serious its gaps are, how much lies downstream of a hypothesis, and what it reads from and feeds", () => {
  const data = graphData({ ...input, issues: [...input.issues, { code: "E-BAD", severity: "error", id: "D-001", message: "broken" }] })
  const tone = (id) => data.nodes.find((n) => n.id === id).tone
  assert.equal(tone("S-001"), "warn")
  assert.equal(tone("D-001"), "bad")
  assert.equal(tone("P-001"), "warn", "a stale product is a gap, not an error")
  assert.equal(tone("Q-001"), "clear")
  const h = data.nodes.find((n) => n.id === "H-001")
  assert.deepEqual(h.counts, { questions: 2, data: 2, products: 1 })
  assert.deepEqual(h.up, ["S-001"])
  assert.deepEqual(h.down, ["Q-001", "Q-002"])
  assert.equal(data.nodes.find((n) => n.id === "Q-001").counts, undefined)
  assert.equal(data.nodes.find((n) => n.id === "Q-001").extra, "Count it.", "a question without gaps shows its approach")
  assert.equal(data.nodes.find((n) => n.id === "S-001").extra, "W-UNVERIFIED: not verified", "a gap comes before anything else")
})

await test("a card is drawn at three levels of detail, and a gap takes the border", () => {
  const svg = drawMap(graphData({ ...input, issues: [{ code: "E-BAD", severity: "error", id: "D-001", message: "broken" }] }))
  assert.match(svg, /<svg class="pf-map-svg pf-lod-mid pf-intro"/)
  assert.equal((svg.match(/class="pf-d pf-d-far"/g) ?? []).length, 8, "every card has a far view")
  assert.match(svg, /class="pf-node pf-k-dataset pf-plain pf-has-gaps pf-t-bad" style="--i:3"/)
  assert.match(svg, /<text class="pf-node-info pf-node-counts"[^>]*>2 questions · 2 data · 1 product<\/text>/)
  assert.match(svg, /class="pf-d pf-d-near"><text class="pf-node-extra"[^>]*>Count it\.<\/text>/)
  assert.match(svg, /class="pf-vchip"/)
})

await test("a node never overlaps another one in its column, and an empty study has an empty layout", () => {
  const { boxes } = layout(graphData(input))
  const list = [...boxes.values()]
  for (const a of list) for (const b of list) if (a !== b && a.x === b.x) assert.ok(a.y + a.h <= b.y || b.y + b.h <= a.y)
  assert.equal(layout({ title: "T", nodes: [], edges: [] }).boxes.size, 0)
})

await test("the same study always draws the same bytes, and the drawing keeps text from the study escaped", () => {
  const hostile = [{ ...objects[0], data: { csl: { title: "<script>x</script>" } } }, ...objects.slice(1)]
  const a = drawMap(graphData({ ...input, objects: hostile }))
  assert.equal(a, drawMap(graphData({ ...input, objects: hostile })))
  assert.doesNotMatch(a, /<script>/)
  assert.match(a, /&lt;script&gt;/)
})

await test("a test is compared by its operator; text and numbers are told apart", () => {
  assert.equal(compare(">", "0.3", 0.1), true)
  assert.equal(compare("==", "0", 0), true)
  assert.equal(compare("==", "a", "a"), true)
  assert.equal(compare("!=", "a", "b"), true)
  assert.equal(compare("between", "5", [1, 5]), true)
  assert.equal(compare("in", "x", ["x", "y"]), true)
  assert.equal(compare("not_null", "", undefined), false)
  assert.equal(compare(">", "abc", 1), undefined)
  assert.equal(compare("matches", "1", 1), undefined)
})

await test("a test reads one row; no row and several rows are told apart from a value", () => {
  const rows = [
    { domain: "integer", violations: "0" },
    { domain: "real", violations: "3" },
    { domain: "real", violations: "4" },
  ]
  const t = { id: "T1", product: "P", where: { domain: "integer" }, field: "violations", op: "==", value: 0 }
  assert.deepEqual(observe(t, rows), { state: "observed", test: t, value: "0", number: 0, met: true })
  assert.equal(observe({ ...t, where: { domain: "real" } }, rows).state, "ambiguous")
  assert.equal(observe({ ...t, where: { domain: "none" } }, rows).state, "missing")
  assert.equal(observe(t, undefined).state, "missing")
})

await test("a gauge marks the value against the threshold, and is not drawn without numbers", () => {
  const t = { id: "T1", product: "P", where: {}, field: "v", op: ">", value: 0 }
  assert.match(gauge(observe(t, [{ v: "3" }])), /class="pf-value pf-met"/)
  assert.match(gauge(observe(t, [{ v: "0" }])), /class="pf-value pf-unmet"/)
  assert.equal(gauge(observe({ ...t, op: "not_null" }, [{ v: "3" }])), undefined)
  assert.equal(gauge(observe(t, [{ v: "abc" }])), undefined)
})

await test("charts are drawn for measure columns only, with the recorded value as the label", () => {
  const columns = [
    { name: "domain", role: "key" },
    { name: "label", role: "label" },
    { name: "rate", role: "measure", format: "0.0%" },
    { name: "bad", role: "measure" },
  ]
  const rows = [
    { domain: "a", label: "Alpha", rate: "0.5", bad: "-1" },
    { domain: "b", label: "Beta", rate: "0.25", bad: "2" },
  ]
  const charts = barCharts(rows, columns, ["domain"])
  assert.equal(charts.length, 1)
  assert.match(charts[0].svg, />50\.0%</)
  assert.match(charts[0].svg, />Alpha</)
  assert.deepEqual(barCharts(rows.slice(0, 1), columns, ["domain"]), [])
})

await test("text is wrapped and cut with an ellipsis", () => {
  assert.deepEqual(wrapText("one two three four", 60, 2), ["one two", "three…"])
})
