import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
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

await test("a paper in papers/ is read through the CLI and its plain files, and knows which alias is the attached study", async () => {
  const state = await loadStudy(fixture({ paper: true }))
  assert.equal(state.state, "ok")
  const [paper, ...others] = state.model.papers
  assert.equal(others.length, 0)
  assert.equal(paper.slug, "demo-paper")
  assert.equal(paper.title, "A paper about addition")
  assert.deepEqual(paper.mounted, ["demo"])
  assert.deepEqual(Object.keys(paper.studies).sort(), ["demo", "other"])
  assert.equal(paper.claim, "Addition is associative.")
  assert.deepEqual(
    paper.sections.map((s) => [s.id, s.content, s.written, s.changed, s.anchor, s.from]),
    [
      ["PS-1", "own", true, false, "ps-1", undefined],
      ["PS-2", "report", true, true, undefined, "demo:R-1"],
      ["PS-3", "own", false, false, "ps-3", undefined],
    ],
  )
  assert.deepEqual(paper.sections[2].answers, ["demo:H-001", "other:H-009"])
  assert.match(paper.text.get("ps-3"), /\{\{cell:demo:P-001#integer@n\}\}/)
  assert.equal(paper.reviews.length, 1)
  assert.equal(paper.reviews[0].disposition, "pending")
  assert.deepEqual(paper.snapshots, ["v1"])
  assert.deepEqual(paper.changedSinceSnapshot, ["PS-2"])
  assert.equal(paper.issues.length, 1)
})

await test("a study without papers has none, and a folder in PAPER_DIRS is searched too, once", async () => {
  assert.deepEqual((await loadStudy(fixture())).model.papers, [])
  const { root, bin } = fixture({ paper: true })
  const state = await loadStudy({ studyDir: root, bin, paperDirs: [join(root, "papers"), join(root, "papers", "demo-paper"), join(root, "nothing-here")] })
  assert.equal(state.model.papers.length, 1)
})

await test("a paper that cannot be read is a problem to show, and the study still loads", async () => {
  const { root, bin } = fixture()
  mkdirSync(join(root, "papers", "broken"), { recursive: true })
  writeFileSync(join(root, "papers", "broken", "PAPER.yaml"), "name: broken\n")
  const state = await loadStudy({ studyDir: root, bin })
  assert.equal(state.state, "ok")
  assert.equal(state.model.papers.length, 0)
  assert.equal(state.model.paperProblems.length, 1)
  assert.match(state.model.paperProblems[0].dir, /broken$/)
})

await test("the schedule and the team are read through `paperflow schedule`; an older CLI without it is a problem to show, not a failure", async () => {
  const state = await loadStudy(fixture())
  assert.equal(state.model.schedule.rows.length, 6)
  assert.deepEqual(
    state.model.schedule.team.members.map((m) => [m.id, m.to]),
    [
      ["alice", undefined],
      ["bob", "2027-01-31"],
    ],
  )
  assert.equal(state.model.stages.hypotheses[0].assignee, "alice")
  assert.equal(state.model.scheduleProblem, undefined)
  const old = await loadStudy(fixture({ legacy: true }))
  assert.equal(old.state, "ok")
  assert.equal(old.model.schedule, undefined)
  assert.match(old.model.scheduleProblem, /schedule/)
})
