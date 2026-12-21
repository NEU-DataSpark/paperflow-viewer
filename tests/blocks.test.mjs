import assert from "node:assert/strict"
import { test } from "node:test"

import { renderBlocks, slugOf, spans, weightOf } from "../src/render/blocks.ts"
import { loadStudy } from "../src/study/load.ts"
import { buildPages } from "../src/study/pages.ts"
import { fixture } from "./helpers.mjs"

const table = (cols) =>
  `| ${Array.from({ length: cols }, (_, i) => `c${i}`).join(" | ")} |\n| ${Array.from({ length: cols }, () => "---").join(" | ")} |\n| ${Array.from({ length: cols }, () => "x").join(" | ")} |`

test("slugOf names a section from its heading", () => {
  assert.equal(slugOf("Decision rule"), "decision-rule")
  assert.equal(slugOf("H-1 <b>Title</b>"), "h-1-title")
})

test("weightOf tells a drawing or a wide table from text and a narrow table", () => {
  assert.equal(weightOf("Just words.\n\n- and a list"), "narrow")
  assert.equal(weightOf(table(2)), "table")
  assert.equal(weightOf(table(5)), "wide")
  assert.equal(weightOf('<svg viewBox="0 0 1 1"></svg>'), "wide")
  assert.equal(weightOf("```json\n{}\n```"), "wide")
  assert.equal(weightOf('<div class="pf-tests"></div>'), "wide")
})

test("spans pairs short sections with the next one and keeps a wide one alone", () => {
  assert.deepEqual(spans(["narrow", "narrow"]), ["6", "6"])
  assert.deepEqual(spans(["narrow", "table"]), ["5", "7"])
  assert.deepEqual(spans(["table", "narrow"]), ["8", "4"])
  assert.deepEqual(spans(["table", "table"]), ["full", "full"])
  assert.deepEqual(spans(["narrow", "wide", "narrow", "narrow"]), ["full", "full", "6", "6"])
  assert.deepEqual(spans(["narrow", "narrow", "narrow"]), ["6", "6", "full"])
})

test("renderBlocks wraps every ## section, keeps the intro and leaves code fences alone", () => {
  const out = renderBlocks("Intro.\n\n## One\n\ntext\n\n## Two\n\n```md\n## not a heading\n```\n")
  assert.match(out, /^Intro\.\n\n<div class="pf-sec" data-sec="one" data-span="full" data-weight="narrow">/)
  assert.equal((out.match(/class="pf-sec"/g) ?? []).length, 2)
  assert.equal((out.match(/<\/div>/g) ?? []).length, 2)
  assert.match(out, /data-sec="two" data-span="full" data-weight="wide"/)
  assert.match(out, /\n## not a heading\n/)
})

test("renderBlocks keeps a heading with nothing under it together with the section below", () => {
  const out = renderBlocks("## Method\n\n## Protocol\n\nSteps.\n")
  assert.equal((out.match(/class="pf-sec"/g) ?? []).length, 1)
  assert.match(out, /data-sec="method"[^>]*>\n\n## Method\n\n## Protocol/)
})

test("renderBlocks leaves a page without sections as it is", () => {
  assert.equal(renderBlocks("Only text.\n"), "Only text.\n")
})

test("a page links objects as entities and writes its tables as grids", async () => {
  const pages = await buildPages(await loadStudy(fixture()))
  const hypothesis = pages.find((p) => p.id === "hypotheses/h-001")
  assert.match(hypothesis.body, /<a class="pf-ent" data-kind="question" data-id="Q-001" href="\/questions\/q-001\/">Q-001<\/a>/)
  assert.match(hypothesis.body, /<div class="pf-tablewrap pf-grid">\n\n\|/)
})
