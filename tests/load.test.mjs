import assert from "node:assert/strict"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

import { loadStudy, splitText } from "../src/study/load.ts"
import { fixture } from "./helpers.mjs"

await test("a folder without STUDY.yaml is an empty state, not a crash", async () => {
  const state = await loadStudy({ studyDir: mkdtempSync(join(tmpdir(), "viewer-")), bin: "paperflow" })
  assert.equal(state.state, "empty")
  assert.match(state.message, /No STUDY\.yaml/)
})

await test("a CLI that cannot run is reported with how to fix it", async () => {
  const { root } = fixture()
  const state = await loadStudy({ studyDir: root, bin: join(root, "missing") })
  assert.equal(state.state, "error")
  assert.match(state.message, /PAPERFLOW_BIN/)
})

await test("a study is read through the CLI and its report text is attached", async () => {
  const state = await loadStudy(fixture())
  assert.equal(state.state, "ok")
  assert.equal(state.model.info.title, "Demo study")
  assert.equal(state.model.objects.length, 9)
  assert.equal(state.model.issues.length, 1)
  assert.equal(state.model.report.title, "Report of the demo")
  assert.match(state.model.report.text.get("text.md#r-1"), /\{\{cell:P-001#integer@n\}\}/)
})

await test("the report text is split at its `## id` headings", () => {
  const parts = splitText("## r-1\n\none\n\n## R-2\n\ntwo\n")
  assert.deepEqual(
    [...parts.entries()],
    [
      ["r-1", "one"],
      ["r-2", "two"],
    ],
  )
})
