import assert from "node:assert/strict"
import { test } from "node:test"

import { loadStudy } from "../src/study/load.ts"
import { buildPages, SECTIONS } from "../src/study/pages.ts"
import { fixture } from "./helpers.mjs"

// Starlight refuses a sidebar entry that has no page, so these slugs must exist in every state.
const FIXED = ["index", "overview", "verdicts", "report", ...SECTIONS.map((s) => `${s.dir}/index`)]

await test("every state has the pages the sidebar links to", async () => {
  for (const state of [{ state: "empty", message: "none" }, { state: "error", message: "broken" }, await loadStudy(fixture())]) {
    const ids = (await buildPages(state)).map((p) => p.id)
    for (const id of FIXED) assert.ok(ids.includes(id), `${state.state}: missing ${id}`)
  }
})

await test("each object of the study gets a page in its section", async () => {
  const ids = (await buildPages(await loadStudy(fixture()))).map((p) => p.id)
  for (const id of ["sources/s-001", "hypotheses/h-001", "questions/q-001", "questions/q-002", "data/d-001", "data/d-002", "rules/equality", "products/p-001"]) assert.ok(ids.includes(id), id)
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

await test("the home page is the map, drawn from the records, with a link on every node", async () => {
  const page = (await buildPages(await loadStudy(fixture()), "/viewer/")).find((p) => p.id === "index")
  assert.equal(page.template, "splash")
  assert.match(page.body, /<svg class="pf-map-svg pf-lod-mid pf-intro"/)
  assert.match(page.body, /role="search"/)
  assert.match(page.body, /<button type="button" class="pf-fchip" data-filter="gaps" aria-pressed="false">Has gaps <b>1<\/b><\/button>/)
  assert.ok(!page.body.includes('data-filter="stale"'), "a filter with nothing to show is not offered")
  assert.match(page.body, /data-focus="H-001"/)
  for (const href of ["/viewer/sources/s-001/", "/viewer/hypotheses/h-001/", "/viewer/questions/q-001/", "/viewer/data/d-001/", "/viewer/products/p-001/", "/viewer/report/#r-1"])
    assert.ok(page.body.includes(`href="${href}"`), href)
  assert.match(page.body, /data-from="S-001" data-to="H-001"/)
  assert.match(page.body, /data-from="H-001" data-to="Q-001"/)
  assert.match(page.body, /data-from="Q-002" data-to="P-001" data-rel="answers"/)
  assert.ok(!/\n\s*\n/.test(page.body), "a blank line would end the HTML block")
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

await test("a test of the decision rule says which question it answers", async () => {
  const page = (await buildPages(await loadStudy(fixture()))).find((p) => p.id === "hypotheses/h-001")
  assert.match(page.body, /<span class="pf-test-question"><a href="\/questions\/q-001\/">Q-001<\/a> How often it holds<\/span>/)
  assert.match(page.body, /<span class="pf-test-question"><a href="\/questions\/q-002\/">Q-002<\/a> How many triples<\/span>/)
})

await test("a hypothesis page lists its questions with their approach, data and products", async () => {
  const page = (await buildPages(await loadStudy(fixture()))).find((p) => p.id === "hypotheses/h-001")
  assert.match(page.body, /## Questions/)
  assert.match(
    page.body,
    /\[Q-001\]\(\/questions\/q-001\/\) How often it holds \| In what share of triples does it hold\? \| Count the triples where both orders agree\. \| \[D-001\]\(\/data\/d-001\/\) \| \[P-001\]\(\/products\/p-001\/\) \(joins 2 questions\)/,
  )
  assert.doesNotMatch(page.body, /Data needed/)
})

await test("the questions section is a table of every question, and each question has a page", async () => {
  const pages = await buildPages(await loadStudy(fixture()))
  const index = pages.find((p) => p.id === "questions/index")
  assert.match(index.body, /\| Question \| Hypothesis \| Asks \| Approach \| Data \| Answered by \|/)
  assert.match(index.body, /\[Q-002\]\(\/questions\/q-002\/\) How many triples \| \[H-001\]/)
  const page = pages.find((p) => p.id === "questions/q-002")
  assert.match(page.body, /\*\*How many triples were drawn\?\*\*/)
  assert.match(page.body, /Approach\.\*\* Count the rows/)
  assert.match(page.body, /Other questions of it \| \[Q-001\]/)
  assert.match(page.body, /Needs data \| \[D-002\]/)
  assert.match(page.body, /`T2`/)
  assert.match(page.body, /Also answers \|/)
})

await test("a product page names the questions it answers and says when it joins several", async () => {
  const page = (await buildPages(await loadStudy(fixture()))).find((p) => p.id === "products/p-001")
  assert.match(page.body, /## Questions answered/)
  assert.match(page.body, /joins the answers to 2 questions/)
  assert.match(page.body, /\[Q-001\]\(\/questions\/q-001\/\) How often it holds/)
})

await test("a dataset page says which questions need it and what it is derived from", async () => {
  const pages = await buildPages(await loadStudy(fixture()))
  const raw = pages.find((p) => p.id === "data/d-001")
  assert.match(raw.body, /Needed by \| \[Q-001\]/)
  assert.match(raw.body, /Source of \| \[D-002\]/)
  const derived = pages.find((p) => p.id === "data/d-002")
  assert.match(derived.body, /Derived from \| \[D-001\]/)
  assert.doesNotMatch(raw.body, /Serves/)
})
