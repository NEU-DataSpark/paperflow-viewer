import assert from "node:assert/strict"
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

import { loadStudy } from "../src/study/load.ts"
import { buildPages } from "../src/study/pages.ts"
import { typesetPapers } from "../src/typeset/site.ts"
import { fixture } from "./helpers.mjs"

const dir = mkdtempSync(join(tmpdir(), "viewer-paper-pdf-"))
const script = (name, body) => {
  const path = join(dir, name)
  writeFileSync(path, body)
  chmodSync(path, 0o755)
  return path
}
const index = { paper: { name: "demo-paper", title: "A paper", snapshot: "v1" }, sections: [], appendix: { datasets: [], rules: [], verdicts: [] } }
const exports_ = script("export.mjs", `process.stdout.write(${JSON.stringify(JSON.stringify(index))})`)
const refuses = script("refuse.mjs", `process.stdout.write(JSON.stringify({ ok: false, reasons: ["1 review is <pending>"] })); process.exit(1)`)
// Stands in for `typst compile paper.typ paper.pdf`.
const typst = script("typst", '#!/bin/sh\necho "%PDF stand-in" > "$3"\n')

const paper = () => ({ dir, slug: "demo-paper" })
const typeset = async (bin, compiler) => {
  const p = paper()
  await typesetPapers([p], bin, compiler)
  return p.pdf
}

await test("a paper is typeset once while its document stays the same", async () => {
  const first = await typeset(exports_, typst)
  assert.equal(readFileSync(first.file, "utf8"), "%PDF stand-in\n")
  const second = await typeset(exports_, join(dir, "not-needed"))
  assert.equal(second.file, first.file)
  assert.ok(existsSync(second.file))
})

await test("a paper without a PDF says why", async () => {
  assert.equal((await typeset(refuses, typst)).reason, "1 review is <pending>")
  writeFileSync(join(dir, "other.mjs"), `process.stdout.write(${JSON.stringify(JSON.stringify({ ...index, paper: { ...index.paper, snapshot: "v2" } }))})`)
  assert.match((await typeset(join(dir, "other.mjs"), join(dir, "no-typst"))).reason, /Typst is not installed/)
})

await test("the overview of a paper previews and offers its PDF, or says why there is none", async () => {
  const state = await loadStudy(fixture({ paper: true }))
  const pageOf = async (id) => (await buildPages(state, "/base/")).find((p) => p.id === id)
  const [model] = state.model.papers

  assert.doesNotMatch((await pageOf("papers/demo-paper/index")).body, /## PDF/)

  model.pdf = { file: "/tmp/x.pdf", version: "abc", notes: [] }
  const overview = await pageOf("papers/demo-paper/index")
  assert.match(overview.body, /<iframe src="\/base\/papers\/demo-paper\/paper\.pdf\?v=abc#/)
  assert.match(overview.body, /download="demo-paper\.pdf"/)
  assert.deepEqual(overview.pdf, { slug: "demo-paper", file: "/tmp/x.pdf" })
  assert.match((await pageOf("papers/demo-paper/read")).body, /Download the typeset PDF/)

  model.pdf = { reason: "<b>pending</b>" }
  const without = await pageOf("papers/demo-paper/index")
  assert.match(without.body, /No PDF yet\..*&lt;b&gt;pending/)
  assert.doesNotMatch(without.body, /<iframe/)
  assert.equal(without.pdf, undefined)
  assert.doesNotMatch((await pageOf("papers/demo-paper/read")).body, /typeset PDF/)
})
