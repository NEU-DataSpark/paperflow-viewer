import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"

import { loadStudy } from "../src/study/load.ts"
import { buildPages } from "../src/study/pages.ts"
import { drawSheet } from "../src/study/poster-sheet.ts"
import { fixture } from "./helpers.mjs"

// The site passes Astro's Markdown renderer; a paragraph per block is enough to see what the sheet hands to it.
const markdown = async (text) => `<p>${text}</p>`
const read = async (options) => (await loadStudy(options)).model.posters[0]

await test("a poster in posters/ is read through the CLI and gets its pages", async () => {
  const state = await loadStudy(fixture({ poster: true }))
  const [poster, ...others] = state.model.posters
  assert.equal(others.length, 0)
  assert.equal(poster.slug, "roadshow")
  assert.equal(poster.roots.length, 2)
  assert.deepEqual(poster.mounted, ["demo"])
  assert.deepEqual(state.model.posterProblems, [])
  const pages = await buildPages(state, "/viewer/")
  const map = pages.find((p) => p.id === "index").body
  assert.match(map, /class="pf-node pf-k-poster[^"]*"[^>]*data-id="poster:roadshow"[^>]*href="\/viewer\/posters\/roadshow\/"/)
  assert.match(map, /class="pf-edge pf-edge-poster" data-from="[^"]+" data-to="poster:roadshow"/)
  assert.match(map, /<summary>Posters <span class="pf-count">1<\/span>/)
  assert.match(pages.find((p) => p.id === "posters/index").body, /\[roadshow\]\(\/viewer\/posters\/roadshow/)
  const page = pages.find((p) => p.id === "posters/roadshow/index")
  assert.equal(page.poster, poster)
  assert.match(page.body, /\/viewer\/posters\/roadshow\/sheet/)
  assert.match(page.body, /1\. Motivation/)
  assert.match(page.body, /W-UNVERIFIED/)
})

await test("a study without posters says so, and a poster the CLI cannot read is a problem, not a crash", async () => {
  const none = await buildPages(await loadStudy(fixture()))
  assert.match(none.find((p) => p.id === "posters/index").body, /No posters yet/)

  const study = fixture({ poster: true })
  writeFileSync(study.bin, `if (process.argv[2] === "poster") {\n  process.stderr.write("unknown command")\n  process.exit(2)\n}\n${readFileSync(study.bin, "utf8")}`)
  const state = await loadStudy(study)
  assert.equal(state.state, "ok")
  assert.deepEqual(state.model.posters, [])
  assert.equal(state.model.posterProblems.length, 1)
})

await test("the sheet has the recorded size, numbered panels, recorded numbers and verdicts, a chart, a table and its references", async () => {
  const sheet = await drawSheet(await read(fixture({ poster: true })), markdown)
  assert.equal(sheet.page, "36in 24in")
  assert.deepEqual(sheet.draft, [])
  assert.match(sheet.html, /--w:3456px;--h:2304px;/)
  assert.match(sheet.html, /--primary:#112233"/)
  assert.match(sheet.html, /grid-template-columns:repeat\(2,/)
  assert.match(sheet.html, /<h2>1\. Motivation<\/h2>/)
  assert.match(sheet.html, /drew <span class="pf-num"[^>]*>2000<\/span> triples \(<sup class="pf-ref">1<\/sup>\)/)
  assert.doesNotMatch(sheet.html, /Not shown/)
  assert.match(sheet.html, /pf-verdict-supported">supported</)
  assert.match(sheet.html, /class="pf-stat"><b><span class="pf-num"[^>]*>31\.5%</)
  assert.match(sheet.html, /data-chart="/)
  assert.match(sheet.html, /<td>integer<\/td><td>2000<\/td><td>31\.5%<\/td>/)
  assert.match(sheet.html, /<li>Peano\. A source\. 1889<\/li>/)
  assert.match(sheet.html, /data:image\/svg\+xml;base64,/)
  assert.match(sheet.html, /\.\.\/outside\.svg cannot be shown/)
  assert.doesNotMatch(sheet.html, /pf-draft/)
})

await test("a chart is drawn in the page from the rows its declaration keeps; `image` asks for the drawn file", async () => {
  const study = fixture({ poster: true })
  const envelope = join(study.root, "products", "P-001", "product.json")
  const declared = JSON.parse(readFileSync(envelope, "utf8"))
  declared.charts[0].where = { domain: "nothing" }
  writeFileSync(envelope, JSON.stringify(declared))
  const drawn = await drawSheet(await read(study), markdown)
  assert.match(drawn.html, /<div class="pf-plot"><div class="pf-chartjs" data-chart="[^"]*&quot;rows&quot;:\[\]/)
  const poster = await read(study)
  poster.status.panels[1].blocks[1].blocks[0].as = "image"
  assert.match((await drawSheet(poster, markdown)).html, /declares no chart rate-by-domain/)
})

await test("a sheet that is not the snapshot, or draws on a product that is not ok, is marked as a draft", async () => {
  const poster = await read(fixture({ poster: true }))
  Object.assign(poster.status, { snapshot: null, changedSinceSnapshot: null, notOk: [{ ref: "demo:P-001", state: "stale", message: "is stale" }] })
  const sheet = await drawSheet(poster, markdown)
  assert.deepEqual(sheet.draft, ["not ok: demo:P-001", "no snapshot"])
  assert.match(sheet.html, /<p class="pf-draft">Draft: not ok: demo:P-001; no snapshot<\/p>/)
  assert.match(sheet.html, /<p class="pf-flag">demo:P-001 is stale<\/p>/)
})

await test("markup in the words of a poster is shown as text", async () => {
  const sheet = await drawSheet(await read(fixture({ poster: true, hostile: true })), async (text) => `${text} <a href="javascript:alert(5)">go</a>`)
  assert.doesNotMatch(sheet.html, /<script/)
  assert.doesNotMatch(sheet.html, /href="javascript:/)
  assert.match(sheet.html, /&lt;script/)
})
