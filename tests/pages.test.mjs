import assert from "node:assert/strict"
import { test } from "node:test"

import { loadStudy } from "../src/study/load.ts"
import { buildPages, SECTIONS } from "../src/study/pages.ts"
import { fixture } from "./helpers.mjs"

// Starlight refuses a sidebar entry that has no page, so these slugs must exist in every state.
const FIXED = ["index", "verdicts", "report", ...SECTIONS.map((s) => `${s.dir}/index`)]

await test("every state has the pages the sidebar links to", async () => {
  for (const state of [{ state: "empty", message: "none" }, { state: "error", message: "broken" }, await loadStudy(fixture())]) {
    const ids = (await buildPages(state)).map((p) => p.id)
    for (const id of FIXED) assert.ok(ids.includes(id), `${state.state}: missing ${id}`)
  }
})

await test("each object of the study gets a page in its section", async () => {
  const ids = (await buildPages(await loadStudy(fixture()))).map((p) => p.id)
  for (const id of ["sources/s-001", "hypotheses/h-001", "data/d-001", "rules/equality", "products/p-001"]) assert.ok(ids.includes(id), id)
})

await test("the report reads its numbers from the product cells and shows them as the column declares", async () => {
  const report = (await buildPages(await loadStudy(fixture()))).find((p) => p.id === "report")
  assert.match(report.body, /We drew <a class="pf-cell" href="\/products\/p-001\/" data-pop="[^"]*P-001#integer@n[^"]*">2000<\/a> triples/)
  assert.match(report.body, />31\.5%<\/a>/)
  assert.match(report.body, /<a class="pf-cite" href="\/sources\/s-001\/" data-pop="[^"]*">S-001<\/a>/)
  assert.match(report.body, /paperflow trace 'P-001#integer@n'/)
})

await test("the links honour the base path", async () => {
  const report = (await buildPages(await loadStudy(fixture()), "/viewer/")).find((p) => p.id === "report")
  assert.match(report.body, /href="\/viewer\/sources\/s-001\/"/)
})

await test("text from the study cannot inject markup", async () => {
  const pages = await buildPages(await loadStudy(fixture({ hostile: true })))
  for (const page of pages) assert.doesNotMatch(page.body, /<script>/, page.id)
  assert.match(pages.find((p) => p.id === "index").body, /&lt;script&gt;/)
})

await test("a product limit is shown beside the product, never hidden", async () => {
  const page = (await buildPages(await loadStudy(fixture()))).find((p) => p.id === "products/p-001")
  assert.match(page.body, /Sample only/)
})

await test("the overview draws the lineage graph itself, from the records, with a link on every node", async () => {
  const page = (await buildPages(await loadStudy(fixture()), "/viewer/")).find((p) => p.id === "index")
  assert.match(page.body, /<svg class="pf-graph-svg"/)
  for (const href of ["/viewer/sources/s-001/", "/viewer/hypotheses/h-001/", "/viewer/data/d-001/", "/viewer/products/p-001/", "/viewer/report/#r-1"])
    assert.ok(page.body.includes(`href="${href}"`), href)
  assert.match(page.body, /data-from="S-001" data-to="H-001"/)
  const svg = page.body.slice(page.body.indexOf("<svg"), page.body.indexOf("</svg>"))
  assert.ok(!/\n\s*\n/.test(svg), "a blank line would end the HTML block")
})

await test("a product table is sortable, keeps the recorded value, and carries its file for the hash check", async () => {
  const page = (await buildPages(await loadStudy(fixture()))).find((p) => p.id === "products/p-001")
  assert.match(page.body, /<table class="pf-sortable">/)
  assert.match(page.body, /<td class="pf-num" data-sort="0\.315">31\.5%<\/td>/)
  assert.match(page.body, /data-verify-sha="[0-9a-f]{64}" data-verify-b64="[A-Za-z0-9+/=]+"/)
})

await test("the decision rule is read against the product data, one test at a time", async () => {
  const page = (await buildPages(await loadStudy(fixture()))).find((p) => p.id === "hypotheses/h-001")
  assert.match(page.body, /pf-test pf-test-met/)
  assert.match(page.body, /<strong>31\.5%<\/strong>/)
  assert.match(page.body, /Supported if all of <span class="pf-chip pf-met">T1<\/span>/)
  assert.match(page.body, /<svg class="pf-gauge"/)
  assert.match(page.body, /does not combine tests into a verdict/)
})
