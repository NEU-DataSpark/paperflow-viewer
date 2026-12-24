import assert from "node:assert/strict"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"

import { loadStudy } from "../src/study/load.ts"
import { buildPages, SECTIONS } from "../src/study/pages.ts"
import { renderBlocks } from "../src/render/blocks.ts"
import { fixture } from "./helpers.mjs"

// Starlight refuses a sidebar entry that has no page, so these slugs must exist in every state.
const FIXED = ["index", "overview", "team", "schedule", "verdicts", "report", "presentation", "outputs", "papers/index", ...SECTIONS.map((s) => `${s.dir}/index`)]

await test("every state has the pages the sidebar links to", async () => {
  for (const state of [{ state: "empty", message: "none" }, { state: "error", message: "broken" }, await loadStudy(fixture())]) {
    const ids = (await buildPages(state)).map((p) => p.id)
    for (const id of FIXED) assert.ok(ids.includes(id), `${state.state}: missing ${id}`)
  }
})

await test("the outputs page lists each document with its state, and the header links to them", async () => {
  const state = await loadStudy(fixture({ paper: true, poster: true }))
  const outputs = async () => (await buildPages(state, "/base/")).find((p) => p.id === "outputs")
  const [model] = state.model.papers

  model.pdf = { file: "/tmp/x.pdf", version: "abc", notes: [] }
  const page = await outputs()
  assert.match(page.body, /## Papers/)
  assert.match(page.body, /href="\/base\/papers\/demo-paper\/read\/">Read<\/a>/)
  assert.match(page.body, /href="\/base\/papers\/demo-paper\/paper\.pdf\?v=abc" download="demo-paper\.pdf"/)
  assert.match(page.body, /href="\/base\/posters\/roadshow\/sheet\/"/)
  assert.deepEqual(
    page.links.map((l) => [l.label, l.href]),
    [
      ["Paper PDF", "/base/papers/demo-paper/paper.pdf?v=abc"],
      ["Poster", "/base/posters/roadshow/sheet/"],
      ["Report", "/base/report/"],
      ["Presentation", "/base/presentation/"],
      ["Outputs", "/base/outputs/"],
    ],
  )

  // Without a PDF the page says why, and the header leads to the full text instead.
  model.pdf = { reason: "a | <b>\nreview" }
  const without = await outputs()
  assert.match(without.body, /No PDF yet: a &#124; &lt;b&gt; review/)
  assert.deepEqual([without.links[0].label, without.links[0].href], ["Paper", "/base/papers/demo-paper/read/"])

  // Several papers are linked to their table.
  state.model.papers.push({ ...model, slug: "second" })
  assert.deepEqual([(await outputs()).links[0].label, (await outputs()).links[0].href], ["Papers", "/base/outputs/#papers"])
})

await test("a study without papers or posters says so, and a state without a study has no header links", async () => {
  const page = (await buildPages(await loadStudy(fixture()))).find((p) => p.id === "outputs")
  assert.match(page.body, /No paper has been read yet/)
  assert.match(page.body, /No poster has been read yet/)
  assert.deepEqual(
    page.links.map((l) => l.label),
    ["Report", "Presentation", "Outputs"],
  )
  const empty = (await buildPages({ state: "empty", message: "none" })).find((p) => p.id === "outputs")
  assert.equal(empty.links, undefined)
})

await test("each object of the study gets a page in its section", async () => {
  const ids = (await buildPages(await loadStudy(fixture()))).map((p) => p.id)
  for (const id of ["sources/s-001", "hypotheses/h-001", "questions/q-001", "questions/q-002", "data/d-001", "data/d-002", "rules/equality", "products/p-001"]) assert.ok(ids.includes(id), id)
})

await test("every link to a report section lands on an element of the report with that ID", async () => {
  const pages = await buildPages(await loadStudy(fixture()))
  const report = renderBlocks(pages.find((p) => p.id === "report").body)
  const targets = new Set(pages.flatMap((p) => [...p.body.matchAll(/href="\/report\/#([^"]+)"/g)].map((m) => m[1])))
  assert.ok(targets.size > 0, "the fixture links to a report section")
  for (const id of targets) assert.match(report, new RegExp(`<div class="pf-sec" id="${id}"`), id)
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
  assert.ok(!page.body.includes('data-from="Q-002" data-to="P-001"'), "the data already leads from the question to the product")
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
  assert.match(page.body, /<span class="pf-test-question"><a class="pf-ent" data-kind="question" data-id="Q-001" href="\/questions\/q-001\/">Q-001<\/a> How often it holds<\/span>/)
  assert.match(page.body, /<span class="pf-test-question"><a class="pf-ent" data-kind="question" data-id="Q-002" href="\/questions\/q-002\/">Q-002<\/a> How many triples<\/span>/)
})

await test("a hypothesis page lists its questions with their approach, data and products", async () => {
  const page = (await buildPages(await loadStudy(fixture()))).find((p) => p.id === "hypotheses/h-001")
  assert.match(page.body, /## Questions/)
  assert.match(
    page.body,
    /<a class="pf-ent" data-kind="question" data-id="Q-001" href="\/questions\/q-001\/">Q-001<\/a> How often it holds \| In what share of triples does it hold\? \| Count the triples where both orders agree\. \| <a class="pf-ent" data-kind="dataset" data-id="D-001" href="\/data\/d-001\/">D-001<\/a> \| <a class="pf-ent" data-kind="product" data-id="P-001" href="\/products\/p-001\/">P-001<\/a> \(joins 2 questions\)/,
  )
  assert.doesNotMatch(page.body, /Data needed/)
})

await test("the questions section is a table of every question, and each question has a page", async () => {
  const pages = await buildPages(await loadStudy(fixture()))
  const index = pages.find((p) => p.id === "questions/index")
  assert.match(index.body, /\| Question \| Hypothesis \| Asks \| Approach \| Data \| Answered by \|/)
  assert.match(
    index.body,
    /<a class="pf-ent" data-kind="question" data-id="Q-002" href="\/questions\/q-002\/">Q-002<\/a> How many triples \| <a class="pf-ent" data-kind="hypothesis" data-id="H-001" /,
  )
  const page = pages.find((p) => p.id === "questions/q-002")
  assert.match(page.body, /\*\*How many triples were drawn\?\*\*/)
  assert.match(page.body, /Approach\.\*\* Count the rows/)
  assert.match(page.body, /Other questions of it \| <a class="pf-ent" data-kind="question" data-id="Q-001" /)
  assert.match(page.body, /Needs data \| <a class="pf-ent" data-kind="dataset" data-id="D-002" /)
  assert.match(page.body, /`T2`/)
  assert.match(page.body, /Also answers \|/)
})

await test("a product page names the questions it answers and says when it joins several", async () => {
  const page = (await buildPages(await loadStudy(fixture()))).find((p) => p.id === "products/p-001")
  assert.match(page.body, /## Questions answered/)
  assert.match(page.body, /joins the answers to 2 questions/)
  assert.match(page.body, /<a class="pf-ent" data-kind="question" data-id="Q-001" href="\/questions\/q-001\/">Q-001<\/a> How often it holds/)
})

await test("a dataset page says which questions need it and what it is derived from", async () => {
  const pages = await buildPages(await loadStudy(fixture()))
  const raw = pages.find((p) => p.id === "data/d-001")
  assert.match(raw.body, /<dt>Needed by<\/dt><dd><a class="pf-ent" data-kind="question" data-id="Q-001" /)
  assert.match(raw.body, /Source of \| <a class="pf-ent" data-kind="dataset" data-id="D-002" /)
  const derived = pages.find((p) => p.id === "data/d-002")
  assert.match(derived.body, /Derived from \| <a class="pf-ent" data-kind="dataset" data-id="D-001" /)
  assert.doesNotMatch(raw.body, /Serves/)
})

await test("a paper gets an index, a page for each section, its reviews and its materials", async () => {
  const pages = await buildPages(await loadStudy(fixture({ paper: true })))
  const ids = pages.map((p) => p.id)
  for (const id of [
    "papers/index",
    "papers/demo-paper/index",
    "papers/demo-paper/read",
    "papers/demo-paper/ps-1",
    "papers/demo-paper/ps-2",
    "papers/demo-paper/ps-3",
    "papers/demo-paper/reviews",
    "papers/demo-paper/history",
    "papers/demo-paper/materials",
  ])
    assert.ok(ids.includes(id), id)
  assert.equal(new Set(ids).size, ids.length, "page ids are unique")
  const byId = new Map(pages.map((p) => [p.id, p]))
  assert.match(byId.get("papers/index").body, /\[demo-paper\]\(\/papers\/demo-paper\/\)/)
  const paper = byId.get("papers/demo-paper/index").body
  assert.match(paper, /Addition is associative\./)
  assert.match(paper, /The attached study/)
  assert.match(paper, /Not attached/)
  assert.match(paper, /changed/)
})

await test("a paper section reads its numbers and citations from the attached study, with the alias taken off", async () => {
  const pages = new Map((await buildPages(await loadStudy(fixture({ paper: true })))).map((p) => [p.id, p]))
  const intro = pages.get("papers/demo-paper/ps-1").body
  assert.match(intro, /<a class="pf-cite" href="\/sources\/s-001\/"[^>]*>S-001<\/a>/)
  const discussion = pages.get("papers/demo-paper/ps-3").body
  assert.match(discussion, /We drew <a class="pf-cell" href="\/products\/p-001\/"[^>]*>2000<\/a> triples/)
  assert.match(discussion, /paperflow trace 'P-001#integer@n'/)
  // A study that is not attached cannot be followed: the number shows as unknown, never as a guess.
  assert.match(discussion, /<a class="pf-cell" href="#"[^>]*>\?<\/a> elsewhere/)
  // A section that takes a report section shows its text; a reference to another study stays plain text.
  assert.match(pages.get("papers/demo-paper/ps-2").body, /We drew/)
  assert.match(discussion, /`other:H-009`/)
})

await test("the full text of a paper has every section in order, numbered citations and a list of references", async () => {
  const pages = new Map((await buildPages(await loadStudy(fixture({ paper: true })))).map((p) => [p.id, p]))
  const read = pages.get("papers/demo-paper/read")
  assert.equal(read.layout, "reading")
  assert.equal(read.label, "Full text")
  const body = read.body
  const at = (text) => body.indexOf(text)
  assert.ok(at("## 1 Introduction {#ps-1}") >= 0 && at("## 1 Introduction") < at("## 2 Results") && at("## 2 Results") < at("## 3 Discussion"), "sections in the order of the outline")
  // Citations are numbered in the order they first appear and link to the list of references on the same page.
  assert.match(body, /<a class="pf-cite pf-cite-n" href="#ref-s-001"[^>]*>\[1\]<\/a>/)
  assert.match(body, /## References \{#references\}/)
  assert.match(body, /<li id="ref-s-001" value="1">/)
  // A section that takes a report section shows the report's text; numbers are read from the product cells.
  assert.match(body, /We drew <a class="pf-cell"[^>]*>2000<\/a> triples/)
  // What is about the records, not the text, is not printed.
  assert.match(body, /class="pf-print" data-print/)
  assert.match(body, /## Numbers in this paper \{#numbers\}/)
  assert.match(body, /pf-noprint[^"]*"><div class="pf-note pf-note-caution"><strong>This is a working copy\.<\/strong>/)
  // The numbers of the full text stay out of the report's table of numbers.
  assert.doesNotMatch(pages.get("report").body, /other:P-001/)
  assert.match(pages.get("papers/demo-paper/index").body, /\[Full text\]\(\/papers\/demo-paper\/read\/\)/)
})

await test("an own section shows its blocks after its text, on its page and in the full text", async () => {
  const study = fixture({ paper: true })
  const outline = join(study.root, "papers", "demo-paper", "outline.yaml")
  writeFileSync(
    outline,
    readFileSync(outline, "utf8").replace(
      "answers: [demo:H-001, other:H-009]}",
      "answers: [demo:H-001, other:H-009], blocks: [{product: demo:P-001, as: chart, chart: rate-by-domain}, {product: demo:P-001, as: table}, {product: other:P-002, as: table}]}",
    ),
  )
  const pages = new Map((await buildPages(await loadStudy(study))).map((p) => [p.id, p]))
  for (const id of ["papers/demo-paper/ps-3", "papers/demo-paper/read"]) {
    const body = pages.get(id).body
    const text = body.indexOf("elsewhere")
    const chart = body.indexOf('id="chart-rate-by-domain"', text)
    const table = body.indexOf("_P-001: Results_", text)
    assert.ok(text >= 0 && chart > text && table > chart, `${id}: text, then the chart, then the table`)
    assert.match(body, /`other:P-002` is in a study that is not attached/)
  }
  // A section without blocks shows its text alone, as before.
  assert.doesNotMatch(pages.get("papers/demo-paper/ps-1").body, /pf-figure|_P-001: Results_/)
})

await test("the numbers of a paper do not leak into the numbers of the report", async () => {
  const pages = new Map((await buildPages(await loadStudy(fixture({ paper: true })))).map((p) => [p.id, p]))
  assert.doesNotMatch(pages.get("report").body, /float64|other:P-001/)
  assert.match(pages.get("papers/demo-paper/ps-3").body, /Numbers in this section/)
})

await test("review comments and materials link into the study, and a pending review is shown as such", async () => {
  const pages = new Map((await buildPages(await loadStudy(fixture({ paper: true })))).map((p) => [p.id, p]))
  const reviews = pages.get("papers/demo-paper/reviews").body
  assert.match(reviews, /pf-pending/)
  assert.match(reviews, /\[PS-3\]\(\/papers\/demo-paper\/ps-3\/\)/)
  assert.match(pages.get("papers/demo-paper/materials").body, /The table/)
  assert.doesNotMatch(reviews, /AI reviewers/)
})

await test("the history of a paper shows each snapshot, the comments on it and the revision that answered them, internal items marked", async () => {
  const pages = new Map((await buildPages(await loadStudy(fixture({ revisions: true })))).map((p) => [p.id, p]))
  const history = pages.get("papers/demo-paper/history").body
  const at = (text) => history.indexOf(text)
  // v1, its comments, the revision to v2, v2, its comments, then the open revision.
  const order = ["## v1 {#v1}", "Comments on v1", "## Revision v2 {#revision-v2}", "## v2 {#v2}", "Comments on v2", "## Revision v3 (open) {#revision-v3}"].map(at)
  assert.ok(
    order.every((n) => n >= 0),
    String(order),
  )
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  )
  assert.match(history, /tagged <code>paper\/demo-paper\/v1<\/code>/)
  assert.match(history, /not tagged in Git/)
  assert.match(history, /pf-dirty/)
  assert.match(history, /Forced over uncommitted changes/)
  assert.match(history, /The reviewer asked for a source\./)
  assert.match(history, /<span class="pf-badge pf-added">added<\/span> \(then \[PS-1\]\(\/papers\/demo-paper\/ps-1\/\)\)/)
  assert.match(history, /Tidied the wording\. \|/)
  assert.match(history, /`A-2` \| <span class="pf-badge pf-done">done<\/span> <span class="pf-badge pf-internal">internal<\/span>/)
  assert.match(history, /\| alice \|/)

  const reviews = pages.get("papers/demo-paper/reviews").body
  assert.match(reviews, /\[A-1 in v2\]\(\/papers\/demo-paper\/history\/#revision-v2\)/)
  assert.match(reviews, /\[A-1 in v3\]\(\/papers\/demo-paper\/history\/#revision-v3\) <span class="pf-badge pf-planned">planned<\/span>/)
  assert.match(reviews, /\| v2 \|$/m)
  assert.match(pages.get("papers/demo-paper/index").body, /\[History\]\(\/papers\/demo-paper\/history\/\): 2 snapshots, 2 revisions/)
})

await test("a paper read with a CLI older than revisions still gets a history page, which says so", async () => {
  const pages = new Map((await buildPages(await loadStudy(fixture({ paper: true })))).map((p) => [p.id, p]))
  assert.match(pages.get("papers/demo-paper/history").body, /does not report revisions/)
  assert.match(pages.get("papers/demo-paper/reviews").body, /\| - \| - \| - \|$/m)
})

await test("a hostile reason is escaped on the history page", async () => {
  const pages = await buildPages(await loadStudy(fixture({ revisions: true, hostile: true })))
  const history = pages.find((p) => p.id === "papers/demo-paper/history").body
  assert.doesNotMatch(history, /<img/)
})

await test("a comment from an AI reviewer is marked as one, with the program and model that played it", async () => {
  const study = fixture({ paper: true })
  writeFileSync(
    join(study.root, "papers", "demo-paper", "reviews", "V-002.yaml"),
    "id: V-002\nschema_version: '1.0'\non: v1\nlabel: claude-skeptic\nreviewer: ai\nagent: claude\nmodel: opus\neffort: high\ngist: The claim is wider than the verdict.\nconcerns: [PS-3]\ndisposition: pending\n",
  )
  const pages = new Map((await buildPages(await loadStudy(study))).map((p) => [p.id, p]))
  const reviews = pages.get("papers/demo-paper/reviews").body
  assert.match(reviews, /claude-skeptic <span class="pf-badge pf-ai">ai<\/span> claude opus/)
  assert.match(reviews, /1 comment came from AI reviewers/)
  assert.match(reviews, /\| R1 \|/)
  assert.match(pages.get("papers/demo-paper/index").body, /2 comments, 2 pending, 1 from AI reviewers/)
})

await test("a paper that cannot be read is listed on the index with the reason", async () => {
  const { root, bin } = fixture()
  mkdirSync(join(root, "papers", "broken"), { recursive: true })
  writeFileSync(join(root, "papers", "broken", "PAPER.yaml"), "name: broken\n")
  const index = (await buildPages(await loadStudy({ studyDir: root, bin }))).find((p) => p.id === "papers/index")
  assert.match(index.body, /A paper cannot be read/)
  assert.match(index.body, /broken/)
})

await test("text from a paper cannot inject markup", async () => {
  const pages = await buildPages(await loadStudy(fixture({ hostile: true, paper: true })))
  for (const page of pages) assert.doesNotMatch(page.body, /<script>/, page.id)
})

// The schedule is read at the day given to buildPages, so these tests pin it: H-001's products are due 2026-12-20 and its rule was finished late.
const pinned = async (state, day = "2026-12-21", base = "/") => buildPages(state, base, day)
const pageOf = (pages, id) => pages.find((p) => p.id === id)

await test("the schedule has the stages of each hypothesis with their timing, and a timeline of them", async () => {
  const schedule = pageOf(await pinned(await loadStudy(fixture())), "schedule").body
  assert.match(schedule, /<svg class="pf-timeline"/)
  assert.match(schedule, /## <a class="pf-ent" data-kind="hypothesis" data-id="H-001" href="\/hypotheses\/h-001\/">H-001<\/a> Addition is associative/)
  assert.match(schedule, /<span class="pf-badge pf-late">late<\/span>/, "the rule was finished after its due date")
  assert.match(schedule, /<span class="pf-badge pf-on-time">on time<\/span>/, "the data was finished by its due date")
  assert.match(schedule, /<span class="pf-badge pf-overdue">overdue<\/span>/, "the products are not finished and their due date has passed")
  assert.match(schedule, /\| Products \| alice \| 2026-12-16 \| 2026-12-20 \| 2026-12-17 \|/)
})

await test("a stage is overdue only after its due date has passed, on the day the page is read", async () => {
  const state = await loadStudy(fixture())
  const onTheDue = pageOf(await pinned(state, "2026-12-20"), "schedule").body
  assert.doesNotMatch(onTheDue, /pf-overdue/, "on the due date it is not overdue yet")
  assert.match(onTheDue, /pf-late/, "the late stage is late on any day")
})

await test("the team lists each member with the period, the stages assigned and the stages finished, linked to the hypotheses", async () => {
  const team = pageOf(await pinned(await loadStudy(fixture())), "team").body
  assert.match(team, /demo team/)
  assert.match(team, /`alice` \| Alice Example \| driver \| 2026-09-01 to now \|/)
  assert.match(team, /`bob` \| - \| reviewer \| 2026-09-01 to 2027-01-31 \|/)
  assert.match(
    team,
    /<a class="pf-ent" data-kind="hypothesis" data-id="H-001" href="\/hypotheses\/h-001\/">H-001<\/a> Rule, 2026-12-01 to 2026-12-10 <span class="pf-badge pf-finished">finished<\/span> <span class="pf-badge pf-late">late<\/span>/,
  )
  assert.match(team, /Rule on 2026-12-12/, "alice finished the rule on the day it was finished")
  assert.doesNotMatch(team, /Not in the team/, "every actor in the schedule is a member")
})

await test("an actor who is not a member is named on the team page, llm included: there are no reserved actors", async () => {
  const state = await loadStudy(fixture())
  state.model.schedule.rows[0].finishedBy = ["llm"]
  const team = pageOf(await pinned(state), "team").body
  assert.match(team, /Not in the team, but named in the schedule: `llm`\./)
})

await test("a study without a team says so on the team page, and its schedule still shows", async () => {
  const state = await loadStudy(fixture({ noTeam: true }))
  const pages = await pinned(state)
  assert.match(pageOf(pages, "team").body, /No team is recorded/)
  assert.match(pageOf(pages, "schedule").body, /<svg class="pf-timeline"/)
})

await test("a team file that cannot be read is not shown as no team", async () => {
  const state = await loadStudy(fixture({ brokenTeam: true }))
  const body = pageOf(await pinned(state), "team").body
  assert.match(body, /The team file cannot be read/)
  assert.doesNotMatch(body, /No team is recorded/)
})

await test("an older CLI without the schedule command is a state of the two pages, and the rest of the site still builds", async () => {
  const state = await loadStudy(fixture({ legacy: true }))
  assert.equal(state.state, "ok")
  const pages = await pinned(state)
  for (const id of ["team", "schedule"]) assert.match(pageOf(pages, id).body, /cannot be shown.*schedule/s, id)
  assert.match(pageOf(pages, "overview").body, /Where each hypothesis stands/)
  assert.doesNotMatch(pageOf(pages, "schedule").body, /<svg/)
})

await test("the current stage of a hypothesis shows its assignee and due date, and the overdue mark, on the overview, the hypothesis and the map", async () => {
  const pages = await pinned(await loadStudy(fixture()), "2026-12-21")
  assert.match(pageOf(pages, "overview").body, /\| alice \| 2026-12-20 <span class="pf-badge pf-overdue">overdue<\/span> \|/)
  assert.match(pageOf(pages, "hypotheses/h-001").body, /<dt>Assigned to<\/dt><dd>alice<\/dd><\/div><div><dt>Due<\/dt><dd>2026-12-20 <span class="pf-badge pf-overdue">overdue<\/span><\/dd>/)
  assert.match(pageOf(pages, "index").body, /assigned to alice, due 2026-12-20, overdue/)
  const earlier = await pinned(await loadStudy(fixture()), "2026-12-19")
  assert.doesNotMatch(pageOf(earlier, "hypotheses/h-001").body, /pf-overdue/)
})

await test("who drafted, collected, built and wrote a record is shown beside it", async () => {
  const pages = await pinned(await loadStudy(fixture()))
  assert.match(pageOf(pages, "questions/q-001").body, /<dt>Drafted by<\/dt><dd>alice on 2026-12-01<\/dd>/)
  assert.match(pageOf(pages, "data/d-001").body, /<dt>Collected<\/dt><dd>2026-12-02 by alice<\/dd>/)
  assert.match(pageOf(pages, "products/p-001").body, /<dt>Built<\/dt><dd>2026-12-03 by alice<\/dd>/)
  assert.match(pageOf(pages, "report").body, /<p class="pf-aside">Written by bob on 2026-12-04\.<\/p>/)
})

await test("the schedule text cannot inject markup", async () => {
  const pages = await pinned(await loadStudy(fixture({ hostile: true })))
  for (const page of pages) assert.doesNotMatch(page.body, /<script>/, page.id)
})

await test("the presentation introduces the study from its records, with the answers of the report read from the product cells", async () => {
  const pages = await pinned(await loadStudy(fixture()))
  const body = pageOf(pages, "presentation").body
  assert.match(body, /\*\*A study for tests\*\*/)
  assert.match(body, /Study <code>demo<\/code>, language <code>en<\/code>: 1 source, 1 hypothesis, 2 questions, 2 datasets, 1 rule, 1 product, 1 report section\./)
  assert.match(body, /The <a href="\/">map<\/a> draws how they relate/)
  assert.match(
    body,
    /\| <a class="pf-ent" data-kind="hypothesis" data-id="H-001" href="\/hypotheses\/h-001\/">H-001<\/a> Addition is associative \| <span class="pf-badge pf-supported">supported<\/span> by bob \| <a class="pf-ent" data-kind="section" data-id="R-1"/,
  )
  assert.match(
    body,
    /\*\*It holds in <a class="pf-cell" href="\/products\/p-001\/" data-pop="[^"]*">31\.5%<\/a> of the triples\.\*\* <a class="pf-ent" data-kind="section" data-id="R-1"[^>]*>R-1<\/a> Results, answering <a class="pf-ent" data-kind="hypothesis" data-id="H-001"/,
  )
  assert.equal((body.match(/It holds in/g) ?? []).length, 1)
  assert.match(body, /### H-001 Addition is associative\n\nIt holds\.\n\nSplit into/)
  assert.match(body, /Decision rule v1, frozen 2026-01-01\./)
  for (const heading of ["## Findings", "## Hypotheses", "### Questions", "### Data", "### Products", "### Rules", "## Sources", "## Report sections", "## Before it is presented"])
    assert.ok(body.includes(heading), heading)
  assert.match(body, /\| Validation \| <span class="pf-badge pf-valid">valid<\/span> 0 errors, 1 warning \|/)
  assert.match(body, /\| Verdicts \| 1 of 1 hypothesis judged \|/)
  assert.match(body, /\| Report \| 1 of 1 hypothesis answered by a written section \|/)
})

await test("a link to the map is the base of the site, never a protocol-relative //", async () => {
  for (const [base, home] of [
    ["/", "/"],
    ["/viewer/", "/viewer/"],
  ]) {
    const pages = await pinned(await loadStudy(fixture()), "2026-12-21", base)
    assert.ok(pageOf(pages, "overview").body.includes(`The [map](${home}) draws`), base)
    assert.ok(pageOf(pages, "presentation").body.includes(`The <a href="${home}">map</a> draws`), base)
    for (const page of pages) assert.doesNotMatch(page.body, /(?:href="|\]\()\/\//, `${base} ${page.id}`)
  }
})

await test("a record page opens with a head: its kind, its badges, its stage and next skill, and a few facts, in one line of HTML", async () => {
  const pages = await pinned(await loadStudy(fixture()))
  const hypothesis = pageOf(pages, "hypotheses/h-001").body
  const head = hypothesis.split("\n")[0]
  assert.match(head, /^<div class="pf-head not-content pf-v-supported" data-kind="hypothesis" data-tone="\w+" style="--th: \d+">/)
  assert.match(head, /<span class="pf-head-kind">Hypothesis<\/span><span class="pf-badge pf-supported">supported<\/span>/)
  assert.match(head, /<ol class="pf-track" aria-label="Stage [^"]+, step \d of 7">/)
  assert.equal((head.match(/aria-current="step"/g) ?? []).length <= 1, true)
  assert.match(head, /<p class="pf-head-next"><span class="pf-head-label">(Next|Done)<\/span>/)
  assert.match(pageOf(pages, "rules/equality").body, /^<div class="pf-head not-content" data-kind="rule"/)
})

await test("the tests of a decision rule sit in the groups the rule names, each a row of its own, without a combined count", async () => {
  const body = pageOf(await pinned(await loadStudy(fixture())), "hypotheses/h-001").body
  assert.match(body, /<div class="pf-test-group" data-side="support"><p class="pf-test-group-head">Supported if all of /)
  assert.match(body, /<div class="pf-test pf-test-met"><code class="pf-test-id">T1<\/code>/)
  assert.doesNotMatch(body, /\d+ of \d+ tests? (are )?met/)
})

await test("the caveats of a product list its warnings first and keep every limit in view", async () => {
  const body = pageOf(await pinned(await loadStudy(fixture())), "products/p-001").body
  assert.match(
    body,
    /<div class="pf-caveats not-content" role="note" aria-label="Caveats of P-001"><p class="pf-caveats-head"><strong>Caveats of P-001<\/strong> <span>1 warning, as the product records them<\/span><\/p><ul class="pf-caveats-warn"><li>Sample only<\/li><\/ul><\/div>/,
  )
})

await test("a product page opens on its figures: each chart beside the values it draws, then the caveats, the questions and the full table", async () => {
  const body = pageOf(await pinned(await loadStudy(fixture())), "products/p-001").body
  const at = (text) => body.indexOf(text)
  for (const heading of ["## Figures", "## Caveats", "## Questions answered", "## Data", "## Lineage"]) assert.ok(at(heading) > 0, heading)
  assert.ok(at("## Figures") < at("## Caveats") && at("## Caveats") < at("## Questions answered") && at("## Questions answered") < at("## Data"))
  assert.doesNotMatch(body, /## Charts/)
  assert.match(
    body,
    /<figure class="pf-figure pf-chartjs-fig pf-figcard not-content" id="chart-rate-by-domain"><figcaption><span class="pf-figcard-title">Rate by domain<\/span><span class="pf-figcard-read">One bar per domain;/,
  )
  assert.match(body, /<tr data-x="integer"><td>integer<\/td><td class="pf-num">31\.5%<\/td><\/tr>/)
  assert.match(body, /H-001 threshold <span class="pf-figcard-at">at y = 10\.0%<\/span>/)
})

await test("the overview links to the list of each kind of record with its count", async () => {
  const body = pageOf(await pinned(await loadStudy(fixture())), "overview").body
  assert.match(body, /<nav class="pf-index not-content" aria-label="Records of the study">/)
  assert.match(body, /<a class="pf-index-item" data-kind="hypothesis" href="\/hypotheses\/"><span class="pf-index-n">\d+<\/span> hypothes[ie]s<\/a>/)
  assert.match(body, /<a class="pf-index-item" data-kind="section" href="\/report\/">/)
})

await test("a product page lists the verdicts that cite it, and says they must be judged again once it is retired", async () => {
  const state = await loadStudy(fixture())
  const productPage = async () => (await buildPages(state)).find((p) => p.id === "products/p-001").body
  const cited = await productPage()
  assert.match(cited, /## Cited by verdicts[\s\S]*data-id="H-001"[\s\S]*pf-supported/)
  assert.doesNotMatch(cited, /E-EVIDENCE-RETIRED/)

  const product = state.model.objects.find((o) => o.id === "P-001")
  product.data.declared.status = "retired"
  assert.match(await productPage(), /This product is retired, so the verdicts below no longer stand[\s\S]*E-EVIDENCE-RETIRED[\s\S]*data-id="H-001"/)
})

await test("a product no verdict cites says so", async () => {
  const state = await loadStudy(fixture())
  state.model.objects.find((o) => o.id === "H-001").data.verdict.evidence = []
  assert.match((await buildPages(state)).find((p) => p.id === "products/p-001").body, /## Cited by verdicts\n\nNo recorded verdict cites this product as evidence\./)
})

await test("a hypothesis page says the verdict must be judged again when a product it cites is retired", async () => {
  const state = await loadStudy(fixture())
  const hypothesisPage = async () => (await buildPages(state)).find((p) => p.id === "hypotheses/h-001").body
  assert.doesNotMatch(await hypothesisPage(), /This verdict no longer stands/)

  state.model.objects.find((o) => o.id === "P-001").data.declared.status = "retired"
  assert.match(
    await hypothesisPage(),
    /<div class="pf-note pf-note-danger"><strong>This verdict no longer stands\.<\/strong> It cites <a[^>]*data-id="P-001"[^>]*>P-001<\/a>, which is retired\.[^<]*<code>E-EVIDENCE-RETIRED<\/code>/,
  )

  state.model.objects.find((o) => o.id === "H-001").data.lifecycle = "retired"
  assert.doesNotMatch(await hypothesisPage(), /This verdict no longer stands/)
})

await test("the verdicts page marks a verdict that cites a retired product and the retired evidence", async () => {
  const state = await loadStudy(fixture())
  const verdictsPage = async () => (await buildPages(state)).find((p) => p.id === "verdicts").body
  const before = await verdictsPage()
  assert.doesNotMatch(before, /no longer stand|judge again|pf-retired/)

  state.model.objects.find((o) => o.id === "P-001").data.declared.status = "retired"
  const after = await verdictsPage()
  assert.match(after, /<div class="pf-note pf-note-danger"><strong>1 verdict no longer stands\.<\/strong> <a[^>]*data-id="H-001"[^>]*>H-001<\/a> cites a retired product\./)
  assert.match(after, /pf-supported">supported<\/span> <span class="pf-badge pf-judge-again">judge again<\/span>/)
  assert.match(after, /data-id="P-001"[^>]*>P-001<\/a> <span class="pf-badge pf-retired">retired<\/span>/)
})

await test("an innovation has a page of its own, stands on its hypothesis and on the map, and a waiver is shown", async () => {
  const study = fixture({ innovation: true })
  const pages = await buildPages(await loadStudy(study), "/", "2026-12-21")
  const page = (id) => pages.find((p) => p.id === id)?.body ?? ""
  assert.match(page("innovations/i-001"), /Nobody has counted the failures/)
  assert.match(page("innovations/i-001"), /## Prior work[\s\S]*Counts where it fails/)
  assert.match(page("innovations/i-001"), /## Searches[\s\S]*OpenAlex/)
  assert.match(page("innovations/index"), /I-001/)
  assert.match(page("hypotheses/h-001"), /## What is new[\s\S]*innovations\/i-001/)
  assert.match(page("hypotheses/h-002"), /Researched without an established innovation[\s\S]*A replication\./)
  assert.match(page("index"), /INNOVATIONS/)
  assert.match(page("index"), /data-from="S-001" data-to="I-001"/)
  assert.match(page("index"), /data-from="I-001" data-to="H-001"/)
})

await test("a study without innovations keeps its six columns and shows nothing about them", async () => {
  const pages = await buildPages(await loadStudy(fixture()), "/", "2026-12-21")
  const page = (id) => pages.find((p) => p.id === id)?.body ?? ""
  assert.doesNotMatch(page("index"), /INNOVATIONS|Innovation ·/)
  assert.doesNotMatch(page("hypotheses/h-001"), /What is new/)
  assert.match(page("innovations/index"), /No innovations yet/)
})
