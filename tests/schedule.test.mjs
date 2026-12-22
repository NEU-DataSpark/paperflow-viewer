import assert from "node:assert/strict"
import { test } from "node:test"

import { dateState, localDate, timeline } from "../src/derive/schedule.ts"

// The schedule drawn by the viewer. Overdue and late are judged against a `today` the caller passes in, so these tests pin it.

const row = (over) => ({ hypothesis: "H-001", title: "T", stage: "rule", state: "current", finishedBy: [], ...over })

const rows = [
  row({ stage: "questions", state: "finished", finishedBy: ["alice"] }),
  row({ stage: "rule", state: "finished", assignee: "alice", start: "2026-12-01", due: "2026-12-10", started: "2026-12-02", finishedBy: ["alice"], finishedAt: "2026-12-12" }),
  row({ stage: "data", state: "finished", assignee: "bob", start: "2026-12-11", due: "2026-12-15", started: "2026-12-11", finishedBy: ["bob"], finishedAt: "2026-12-14" }),
  row({ stage: "products", state: "current", assignee: "alice", start: "2026-12-16", due: "2026-12-20", started: "2026-12-17" }),
  row({ stage: "verdict", state: "waiting", assignee: "bob", start: "2027-01-04", due: "2027-01-08" }),
  row({ stage: "report", state: "waiting" }),
]

await test("a stage is overdue when it is not finished and its due date is before today, not on it", () => {
  assert.equal(dateState({ finished: false, due: "2026-12-20" }, "2026-12-21"), "overdue")
  assert.equal(dateState({ finished: false, due: "2026-12-21" }, "2026-12-21"), undefined, "due today is not overdue yet")
  assert.equal(dateState({ finished: false, due: "2027-01-08" }, "2026-12-21"), undefined)
  assert.equal(dateState({ finished: false }, "2026-12-21"), undefined, "no due date, nothing to be overdue against")
})

await test("a finished stage is late when it was finished after its due date, and on time on or before it", () => {
  assert.equal(dateState({ finished: true, due: "2026-12-10", finishedAt: "2026-12-12" }, "2026-12-21"), "late")
  assert.equal(dateState({ finished: true, due: "2026-12-10", finishedAt: "2026-12-10" }, "2026-12-21"), "on time")
  assert.equal(dateState({ finished: true, due: "2026-12-15", finishedAt: "2026-12-14" }, "2026-12-21"), "on time")
  assert.equal(dateState({ finished: true, due: "2026-12-15" }, "2026-12-21"), undefined, "no finish date: nothing to compare")
  assert.equal(dateState({ finished: true, finishedAt: "2026-12-14" }, "2026-12-21"), undefined, "no due date")
})

await test("the state depends on the day it is asked for, and on nothing else", () => {
  const item = { finished: false, due: "2026-12-20" }
  assert.equal(dateState(item, "2026-12-20"), undefined)
  assert.equal(dateState(item, "2026-12-21"), "overdue")
  assert.equal(dateState(item, "2026-12-21"), "overdue", "the same day gives the same answer")
})

await test("the local day is written as YYYY-MM-DD with the local calendar", () => {
  assert.equal(localDate(new Date(2026, 11, 21, 23, 59)), "2026-12-21")
  assert.equal(localDate(new Date(2027, 0, 4, 0, 1)), "2027-01-04")
})

await test("the timeline has one row per stage that is assigned or dated, and the same bytes for the same input", () => {
  const a = timeline(rows, "2026-12-21")
  const b = timeline(
    rows.map((r) => ({ ...r })),
    "2026-12-21",
  )
  assert.equal(a, b)
  assert.equal((a.match(/<g class="pf-tl-row"/g) ?? []).length, 4, "questions and report have neither a person nor a date")
  assert.match(a, /<line class="pf-tl-today" /)
  assert.match(a, /today 2026-12-21/)
  assert.ok(!/\n/.test(a), "a line break would end the HTML block of the page")
})

await test("the timeline marks overdue, late and on-time stages with classes, and moves the today line with the day", () => {
  const svg = timeline(rows, "2026-12-21")
  assert.match(svg, /class="pf-tl-label pf-tl-overdue"/, "the products stage is overdue")
  assert.match(svg, /class="pf-tl-plan pf-tl-overdue"/)
  assert.match(svg, /class="pf-tl-done pf-tl-late"/, "the rule stage was finished late")
  assert.match(svg, /class="pf-tl-done pf-tl-ontime"/, "the data stage was finished on time")
  assert.match(svg, /class="pf-tl-work pf-tl-open"/, "the products work is open")
  // The key at the foot names the classes too, so the rows are compared up to the today line.
  const bars = (svg) => svg.slice(0, svg.indexOf('<line class="pf-tl-today"'))
  const earlier = timeline(rows, "2026-12-18")
  assert.doesNotMatch(bars(earlier), /pf-tl-overdue/, "before the due date nothing is overdue")
  assert.match(earlier, /today 2026-12-18/)
  assert.notEqual(earlier, svg)
})

await test("the timeline escapes the names it draws and needs at least one dated stage", () => {
  const svg = timeline([row({ assignee: "<b>x</b>", start: "2026-12-01", due: "2026-12-02" })], "2026-12-21")
  assert.doesNotMatch(svg, /<b>x<\/b>/)
  assert.match(svg, /&lt;b&gt;x&lt;\/b&gt;/)
  assert.equal(timeline([row({})], "2026-12-21"), undefined, "nothing dated, nothing to draw")
  assert.equal(timeline(rows, "not a day"), undefined)
})
