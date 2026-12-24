import assert from "node:assert/strict"
import { test } from "node:test"

import { chartCard, chartFigure, defaultCharts, productChartData } from "../src/derive/charts.ts"
import { graphData } from "../src/derive/graph.ts"
import { drawMap, layout } from "../src/derive/map.ts"
import { compare, gauge, observe } from "../src/derive/rules.ts"
import { wrapText } from "../src/derive/text.ts"
import { themeHue } from "../src/derive/theme.ts"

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
    ["D-001>D-002", "D-002>P-001", "H-001>Q-001", "H-001>Q-002", "P-001>R-1", "Q-001>D-001", "Q-002>D-002", "S-001>H-001"],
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

await test("a product that answers several questions says so, and its edges join them when no data leads there", () => {
  // Without inputs nothing else leads from the questions to the product, so the `answers` edges are the direct step.
  const bare = objects.map((o) => (o.id === "P-001" ? { ...o, data: { ...o.data, declared: { ...o.data.declared, inputs: [] } } } : o))
  const data = graphData({ ...input, objects: bare })
  assert.deepEqual(data.nodes.find((n) => n.id === "P-001").facts, [{ label: "Joins the answers to", value: "Q-001, Q-002" }])
  assert.deepEqual(
    data.edges.filter((e) => e.rel === "answers").map((e) => `${e.from}>${e.to}`),
    ["Q-001>P-001", "Q-002>P-001"],
  )
  const svg = drawMap(data)
  assert.match(svg, /class="pf-edge pf-edge-answers" data-from="Q-001" data-to="P-001" data-rel="answers"/)
  assert.match(svg, /class="pf-edge" data-from="D-001" data-to="D-002"/)
})

await test("an edge that a longer path already says is not drawn, and a loop in the records keeps everything reachable", () => {
  const data = graphData(input)
  // P-001 reads D-001 and D-002, and D-002 is derived from D-001: only the last step is a line.
  assert.deepEqual(data.nodes.find((n) => n.id === "P-001").up, ["D-002"])
  assert.deepEqual(data.nodes.find((n) => n.id === "D-001").down, ["D-002"])
  // The record of the product still names both questions it answers.
  assert.deepEqual(data.nodes.find((n) => n.id === "P-001").facts, [{ label: "Joins the answers to", value: "Q-001, Q-002" }])
  const loop = objects.map((o) => (o.id === "D-001" ? { ...o, data: { ...o.data, derived_from: ["D-002"] } } : o))
  const looped = graphData({ ...input, objects: loop })
  const seen = new Set(["Q-001"])
  for (const id of seen) for (const to of looped.nodes.find((n) => n.id === id).down) seen.add(to)
  for (const id of ["D-001", "D-002", "P-001", "R-1"]) assert.ok(seen.has(id), id)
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
  // The track is drawn on the full face of the card and on the compact one.
  assert.equal((svg.match(/class="pf-seg pf-seg-done"/g) ?? []).length, 6)
  assert.equal((svg.match(/class="pf-seg pf-seg-now"/g) ?? []).length, 2)
  assert.equal((svg.match(/class="pf-seg pf-seg-todo"/g) ?? []).length, 6)
  assert.equal((svg.match(/<g class="pf-tile">/g) ?? []).length, 8, "every card has a compact face")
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
  for (const a of list) for (const b of list) if (a !== b && a.x < b.x + b.w && b.x < a.x + a.w) assert.ok(a.y + a.h <= b.y || b.y + b.h <= a.y)
  assert.equal(layout({ title: "T", nodes: [], edges: [] }).boxes.size, 0)
})

await test("data derived from data stands under it, one step in, and its line never runs behind a card", () => {
  const dataset = (id, ...from) => ({ id, kind: "dataset", file: "", data: { title: id, derived_from: from } })
  const sets = [dataset("D-001"), dataset("D-002"), dataset("D-003", "D-001", "D-002"), dataset("D-004", "D-001")]
  const data = graphData({ ...input, objects: sets, stale: [], stages: [], issues: [] })
  const { boxes, tree } = layout(data)
  const order = [...boxes].sort(([, a], [, b]) => a.y - b.y).map(([id]) => id)
  assert.deepEqual(order, ["D-001", "D-003", "D-004", "D-002"], "what is derived follows its first source")
  const [root, child] = [boxes.get("D-001"), boxes.get("D-003")]
  assert.equal(child.x, root.x + 22)
  assert.equal(child.x + child.w, root.x + root.w, "the right sides stay in line")
  assert.deepEqual([...tree].sort(), ["D-001\0D-003", "D-001\0D-004"])
  const svg = drawMap(data)
  assert.match(svg, /data-from="D-001" data-to="D-004" data-tree d="M[\d.]+ [\d.]+ V[\d.]+ Q/)
  // The second source of D-003 goes round the left side of the column.
  assert.match(svg, new RegExp(`data-from="D-002" data-to="D-003" d="M${root.x} [\\d.]+ H${root.x - 9} V`))
  assert.ok(svg.indexOf('data-id="D-004"') < svg.indexOf('data-id="D-002"'), "the cards are written in the order they are seen")
  const loop = graphData({ ...input, objects: [dataset("D-001", "D-002"), dataset("D-002", "D-001")], stale: [], stages: [], issues: [] })
  assert.equal(layout(loop).boxes.size, 2)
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

await test("default charts: lines on an ordered key, bars on names, measures grouped by unit", () => {
  const columns = [
    { name: "speed", role: "key" },
    { name: "label", role: "label" },
    { name: "wer", role: "measure", unit: "ratio" },
    { name: "saved", role: "measure", unit: "ratio" },
    { name: "seconds", role: "measure", unit: "s" },
    { name: "note", role: "measure" },
  ]
  const rows = [
    { speed: "1.0", label: "Normal", wer: "0.10", saved: "0", seconds: "60", note: "n/a" },
    { speed: "2.0", label: "Double", wer: "0.12", saved: "0.5", seconds: "30", note: "" },
  ]
  const charts = defaultCharts(rows, columns, ["speed"])
  assert.deepEqual(
    charts.map((c) => [c.type, c.x.scale, c.y.map((y) => y.column)]),
    [
      ["line", "linear", ["wer", "saved"]],
      ["line", "linear", ["seconds"]],
    ],
  )
  const named = defaultCharts([{ ...rows[0], speed: "fast" }, rows[1]], columns, ["speed"])
  assert.equal(named[0].type, "bar")
  assert.equal(named[0].x.scale, "category")
  assert.deepEqual(defaultCharts(rows.slice(0, 1), columns, ["speed"]), [])
  // A second key column becomes the series, and each measure gets its own chart.
  const two = defaultCharts(
    rows.map((r, i) => ({ ...r, segments: String(i + 1) })),
    [{ name: "segments", role: "key" }, ...columns],
    ["speed", "segments"],
  )
  assert.equal(two[0].series, "segments")
  assert.equal(two.length, 3)
})

await test("declared charts win over defaults and carry only the cells they name", () => {
  const columns = [
    { name: "k", role: "key" },
    { name: "v", role: "measure", unit: "s" },
    { name: "v_low", role: "measure" },
    { name: "v_high", role: "measure" },
    { name: "other", role: "measure" },
  ]
  const rows = [
    { k: "a", v: "1", v_low: "0.5", v_high: "1.5", other: "9" },
    { k: "b", v: "2", v_low: "1.5", v_high: "2.5", other: "9" },
  ]
  const spec = { id: "v-by-k", type: "bar", title: "V <by> k", alt: "Bars of v", x: { column: "k" }, y: [{ column: "v", low: "v_low", high: "v_high" }], interval: "95% CI", references: [] }
  const [chart] = productChartData([spec], rows, columns, ["k"])
  assert.equal(chart.declared, true)
  assert.deepEqual(Object.keys(chart.rows[0]), ["k", "v", "v_low", "v_high"])
  assert.equal(chart.columns.find((c) => c.name === "v").unit, "s")
  const html = chartFigure(chart)
  assert.ok(!html.includes("\n"))
  assert.match(html, /id="chart-v-by-k"/)
  assert.match(html, /V &lt;by&gt; k/)
  assert.match(html, /Interval: 95% CI\./)
  assert.doesNotMatch(html, /Default chart/)
  assert.match(html, /data-chart="\{&quot;spec&quot;/)
  const [fallback] = productChartData([], rows, columns, ["k"])
  assert.equal(fallback.declared, false)
  assert.match(chartFigure(fallback), /Default chart: the product declares no charts\./)
})

await test("a chart card lists only the drawn rows of the columns it names, keyed for the hover link, and escapes what it shows", () => {
  const columns = [
    { name: "speed", role: "key" },
    { name: "segments", role: "key" },
    { name: "wer", role: "measure", format: "0.0%" },
    { name: "saved", role: "measure", format: "0.0%" },
  ]
  const rows = [
    { speed: "2", segments: "1", wer: "0.05", saved: "" },
    { speed: "2", segments: "4", wer: "", saved: "0.3" },
    { speed: "3", segments: "4", wer: "", saved: "0.35" },
  ]
  const spec = {
    id: "saved",
    type: "line",
    title: "Saved <by> segments",
    alt: "Lines of saved time",
    x: { column: "segments", scale: "linear" },
    y: [{ column: "saved" }],
    series: "speed",
    references: [{ axis: "y", value: 0.4, label: "H-002 needs 40%" }],
  }
  const [chart] = productChartData([spec], rows, columns, ["speed", "segments"])
  const html = chartCard(chart)
  assert.ok(!html.includes("\n"))
  assert.match(html, /Saved &lt;by&gt; segments/)
  assert.equal((html.match(/<tr data-x=/g) ?? []).length, 2)
  assert.match(html, /<tr data-x="4" data-series="3"><td class="pf-num">3<\/td><td class="pf-num">4<\/td><td class="pf-num">35\.0%<\/td><\/tr>/)
  assert.match(html, /H-002 needs 40% <span class="pf-figcard-at">at y = 40\.0%<\/span>/)
  assert.doesNotMatch(html, /Default chart/)
})

await test("text is wrapped and cut with an ellipsis", () => {
  assert.deepEqual(wrapText("one two three four", 60, 2), ["one two", "three…"])
})

await test("a hypothesis gets a fixed theme hue from the hash of its ID, and only a hypothesis does", () => {
  assert.equal(themeHue("H-001"), themeHue("H-001"))
  const hues = ["H-001", "H-002", "H-003", "H-004", "H-005"].map(themeHue)
  for (const h of hues) assert.ok(Number.isInteger(h) && h >= 0 && h < 360)
  assert.equal(new Set(hues).size, hues.length, "neighbouring IDs do not share a hue")
  const svg = drawMap(graphData(input))
  assert.equal(svg, drawMap(graphData(input)))
  assert.match(svg, new RegExp(`<a class="pf-node pf-k-hypothesis[^"]*" style="--i:1;--th:${themeHue("H-001")}" data-id="H-001"`))
  assert.equal((svg.match(/--th:/g) ?? []).length, 1)
})

const paper = (slug, ids = ["PS-1", "PS-2"], extra = {}) => ({
  dir: `/papers/${slug}`,
  slug,
  name: slug,
  title: `Paper ${slug}`,
  venue: "Example",
  studies: { s: "../.." },
  mounted: ["s"],
  claim: "A claim.",
  selected: [],
  excluded: [],
  unaccounted: [],
  materials: [],
  sections: ids.map((id, i) => ({
    id,
    title: `Section ${id}`,
    kind: i === 0 ? "introduction" : "results",
    content: i === 0 ? "own" : "report",
    written: true,
    changed: false,
    from: i === 0 ? undefined : "s:R-1",
    answers: i === 0 ? [] : ["s:H-001", "x:H-001"],
    uses: i === 0 ? ["s:S-001"] : ["s:P-001", "s:rule-name"],
  })),
  text: new Map(),
  reviews: [],
  snapshots: [],
  snapshot: null,
  changedSinceSnapshot: [],
  issues: [],
  ...extra,
})

await test("a paper is a block of its own: a card for the paper, a card for each section, and edges from what a section takes, answers and uses", () => {
  const data = graphData({ ...input, papers: [paper("p")], paperHref: (p, s) => `/papers/${p.slug}/${s ?? ""}` })
  const nodes = data.nodes.filter((n) => n.column === "paper" || n.column === "paper_section")
  assert.deepEqual(
    nodes.map((n) => [n.id, n.column, n.tag]),
    [
      ["paper:p", "paper", "p"],
      ["PS-1", "paper_section", "PS-1"],
      ["PS-2", "paper_section", "PS-2"],
    ],
  )
  assert.equal(nodes[2].href, "/papers/p/PS-2")
  const paperEdges = data.edges.filter((e) => e.rel === "paper").map((e) => `${e.from}>${e.to}`)
  // A reference to another study, to a rule (not a node) and to an object that does not exist draws no edge.
  // PS-2 also draws on H-001 and P-001, which lead to R-1: only the line from R-1 is drawn.
  assert.deepEqual(paperEdges, ["R-1>PS-2", "S-001>PS-1"])
  assert.deepEqual(data.nodes.find((n) => n.id === "H-001").counts, { questions: 2, data: 2, products: 1 })
})

await test("what the records say about a paper is its gaps: not written, changed, pending reviews and the issues of the validation", () => {
  const p = paper("p", ["PS-1", "PS-2"], {
    snapshot: "v1",
    changedSinceSnapshot: ["PS-2"],
    reviews: [{ id: "V-001", gist: "x", concerns: [], changes: [], disposition: "pending" }],
    issues: [
      { code: "E-REF", severity: "error", id: "PS-1", message: "bad ref" },
      { code: "W-UNVERIFIED", severity: "warning", id: "s:S-001", message: "s:S-001 is cited in PS-2 but its source is not verified" },
      { code: "W-UNACCOUNTED", severity: "warning", id: "s:H-009", message: "s:H-009 is not accounted for" },
    ],
  })
  p.sections[0].written = false
  p.sections[1].changed = true
  const data = graphData({ ...input, papers: [p] })
  const gaps = (id) => data.nodes.find((n) => n.id === id).gaps.map((g) => g.label)
  assert.deepEqual(gaps("PS-1"), ["not written", "error"])
  assert.deepEqual(gaps("PS-2"), ["changed", "warning"])
  assert.deepEqual(gaps("paper:p"), ["warning", "reviews pending"])
  assert.equal(data.nodes.find((n) => n.id === "PS-1").tone, "bad")
})

await test("two papers with a section of the same ID keep their cards apart", () => {
  const data = graphData({ ...input, papers: [paper("a"), paper("b", ["PS-1"])] })
  const ids = data.nodes.filter((n) => n.column === "paper_section").map((n) => n.id)
  assert.deepEqual(ids, ["a/PS-1", "a/PS-2", "b/PS-1"])
  assert.equal(new Set(data.nodes.map((n) => n.id)).size, data.nodes.length)
  assert.equal(data.nodes.find((n) => n.id === "b/PS-1").tag, "PS-1")
})

await test("the papers stand in a framed block to the right of the report, from the top, and do not change where the study sits", () => {
  const plain = layout(graphData(input))
  const data = graphData({ ...input, papers: [paper("a"), paper("b")] })
  const { boxes, frames, width } = layout(data)
  assert.equal(frames.length, 2)
  const report = boxes.get("R-1")
  for (const f of frames) assert.ok(f.x >= report.x + report.w + 100, "set apart by a wide gap")
  for (const n of data.nodes.filter((n) => n.column === "paper" || n.column === "paper_section")) {
    const b = boxes.get(n.id)
    const f = frames.find((f) => f.paper === n.paper)
    assert.ok(b.x > f.x && b.x + b.w < f.x + f.w && b.y > f.y && b.y + b.h < f.y + f.h, `${n.id} is inside its frame`)
  }
  assert.ok(frames[1].y >= frames[0].y + frames[0].h, "the frames do not overlap")
  assert.ok(width > plain.width)
  for (const id of ["S-001", "H-001", "R-1"]) assert.deepEqual(boxes.get(id), plain.boxes.get(id))
  // The sections are tight and in reading order, like the outline of a document.
  assert.ok(boxes.get("a/PS-1").y < boxes.get("a/PS-2").y)
})

await test("the map draws the paper block, and keeps its lines for the moment a card on either end is lit", () => {
  const svg = drawMap(graphData({ ...input, papers: [paper("p")] }))
  assert.match(svg, /<g class="pf-dock" data-paper="p">/)
  assert.match(svg, /class="pf-node pf-k-paper_section pf-plain"[^>]*data-id="PS-2"/)
  assert.match(svg, /class="pf-edge pf-edge-paper" data-from="R-1" data-to="PS-2"/)
  assert.match(svg, /&quot;id&quot;:&quot;PS-2&quot;,&quot;kind&quot;:&quot;Paper section&quot;/)
  assert.equal(drawMap(graphData({ ...input, papers: [paper("p")] })), svg, "the same bytes every time")
  assert.doesNotMatch(drawMap(graphData(input)), /pf-dock/)
})

const poster = (slug, extra = {}) => ({
  dir: `/posters/${slug}`,
  slug,
  roots: [],
  mounted: ["s"],
  issues: [],
  status: {
    poster: { name: slug, title: `Poster \`${slug}\``, authors: [], event: "Demo day" },
    panels: [
      {
        title: "One",
        blocks: [
          {
            type: "row",
            blocks: [
              {
                type: "hypotheses",
                items: [
                  { ref: "s:H-001", label: "h", status: null },
                  { ref: "x:H-001", label: "h", status: null },
                ],
              },
            ],
          },
        ],
      },
    ],
    products: [{ ref: "s:P-001", record: "", files: [] }],
    sources: [{ ref: "s:S-001", record: "" }],
    studies: ["s", "x"],
    notOk: [],
    snapshot: "v1",
    changedSinceSnapshot: [],
    errors: 0,
    warnings: 0,
  },
  ...extra,
})

await test("a poster is one card that names what it shows, joined by the direct steps of what it draws on", () => {
  const data = graphData({ ...input, posters: [poster("p")], posterHref: (p) => `/posters/${p.slug}` })
  const node = data.nodes.find((n) => n.id === "poster:p")
  assert.deepEqual([node.column, node.tag, node.title, node.info, node.href], ["poster", "p", "Poster p", "1 panel · v1", "/posters/p"])
  // H-001 and S-001 lead to P-001: only the line from P-001 is drawn, and the card still names all three.
  assert.deepEqual(node.up, ["P-001"])
  assert.deepEqual(
    node.facts.filter((f) => ["Hypotheses", "Products", "Sources"].includes(f.label)).map((f) => f.value),
    ["s:H-001, x:H-001", "s:P-001", "s:S-001"],
  )
  assert.equal(data.edges.find((e) => e.to === "poster:p").rel, "poster")
  // A study that is not attached draws no edge.
  const other = graphData({ ...input, posters: [poster("p", { mounted: [] })] })
  assert.deepEqual(other.nodes.find((n) => n.id === "poster:p").up, [])
})

await test("what the records say about a poster is its gaps: what is not ok, what changed and the issues of the validation", () => {
  const p = poster("p", { issues: [{ code: "E-REF", severity: "error", id: "s:P-001", message: "bad ref" }] })
  Object.assign(p.status, { notOk: [{ ref: "s:P-001", state: "stale", message: "is stale" }], changedSinceSnapshot: ["text.md"] })
  const node = graphData({ ...input, posters: [p] }).nodes.find((n) => n.id === "poster:p")
  assert.deepEqual(
    node.gaps.map((g) => g.label),
    ["stale", "changed", "error"],
  )
  assert.equal(node.tone, "bad")
})

await test("the map draws each poster in a frame of its own under the papers", () => {
  const data = graphData({ ...input, papers: [paper("p")], posters: [poster("a"), poster("b")] })
  const { boxes, frames } = layout(data)
  assert.deepEqual(
    frames.map((f) => f.paper ?? f.poster),
    ["p", "a", "b"],
  )
  frames.reduce((above, f) => (assert.ok(f.y >= above.y + above.h && f.x === above.x), f))
  assert.ok(boxes.get("poster:a").y > frames[1].y)
  const svg = drawMap(data)
  assert.match(svg, /<g class="pf-dock" data-poster="a">.*>POSTER</)
  assert.match(svg, /class="pf-node pf-k-poster pf-plain"[^>]*data-id="poster:a"/)
  assert.match(svg, /class="pf-edge pf-edge-poster" data-from="P-001" data-to="poster:a"/)
})
