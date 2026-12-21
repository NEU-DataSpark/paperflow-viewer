import assert from "node:assert/strict"
import { test } from "node:test"

import { barCharts } from "../src/derive/charts.ts"
import { drawGraph, graphData } from "../src/derive/graph.ts"
import { compare, gauge, observe } from "../src/derive/rules.ts"
import { wrapText } from "../src/derive/text.ts"

const objects = [
  { id: "S-001", kind: "source", file: "", data: { csl: { title: "Source" }, type: "web" } },
  { id: "H-001", kind: "hypothesis", file: "", data: { title: "Hyp", basis: [{ source: "S-001" }, { source: "S-404" }], data_needs: ["D-001"], verdict: { status: "supported" } } },
  { id: "D-001", kind: "dataset", file: "", data: { title: "Data", serves: ["H-001"] } },
  { id: "P-001", kind: "product", file: "", data: { declared: { inputs: ["D-001"], kind: "table" }, envelope: { title: "Prod", kind: "table", status: "ok" } } },
  { id: "P-002", kind: "product", file: "", data: { declared: { kind: "study-overview" }, envelope: { title: "Overview", kind: "study-overview" } } },
  { id: "R-1", kind: "section", file: "", data: { title: "Results", answers: ["H-001"], uses: ["P-001"] } },
]
const input = { title: "T", objects, stale: [{ id: "P-001" }], href: (kind, id) => `/${kind}/${id}/` }

await test("the graph is read from the records; a missing object draws no edge and an overview product is left out", () => {
  const data = graphData(input)
  assert.deepEqual(
    data.nodes.map((n) => n.id),
    ["S-001", "H-001", "D-001", "P-001", "R-1"],
  )
  assert.deepEqual(
    data.edges.map((e) => `${e.from}>${e.to}`),
    ["D-001>P-001", "H-001>D-001", "P-001>R-1", "S-001>H-001"],
  )
  assert.equal(data.nodes.find((n) => n.id === "R-1").info, "1 supported")
  assert.equal(data.nodes.find((n) => n.id === "P-001").stale, true)
})

await test("the same study always draws the same bytes, and the drawing keeps text from the study escaped", () => {
  const hostile = [{ ...objects[0], data: { csl: { title: "<script>x</script>" } } }, ...objects.slice(1)]
  const a = drawGraph(graphData({ ...input, objects: hostile }))
  assert.equal(a, drawGraph(graphData({ ...input, objects: hostile })))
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
