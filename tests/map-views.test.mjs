import assert from "node:assert/strict"
import { test } from "node:test"

import { TILE } from "../src/derive/map.ts"

await import("../public/map-views.js")
const { arrange, focusSet, correspondences } = globalThis.pfViews

const card = (id, col, extra = {}) => ({ id, col, depth: 0, w: col === "source" ? 184 : 248, h: col === "hypothesis" ? 142 : 88, ...extra })
/** A study with long columns, as a real one has. */
const cards = [
  ...Array.from({ length: 14 }, (_, i) => card(`S-${i}`, "source")),
  card("H-1", "hypothesis"),
  ...Array.from({ length: 5 }, (_, i) => card(`Q-${i}`, "question")),
  ...Array.from({ length: 14 }, (_, i) => card(`D-${i}`, "dataset")),
  ...Array.from({ length: 15 }, (_, i) => card(`P-${i}`, "product")),
  card("paper:a", "paper", { group: "paper:a", w: 232, h: 118 }),
  ...Array.from({ length: 10 }, (_, i) => card(`PS-${i}`, "paper_section", { group: "paper:a", w: 232, h: 58 })),
]

const overlaps = (boxes) => boxes.some((a, i) => boxes.slice(i + 1).some((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h))

await test("every card has a place, none covers another, and compact cards are used when full ones would be too small to read", () => {
  for (const area of [
    { w: 1500, h: 830 },
    { w: 1000, h: 560 },
    { w: 4000, h: 2400 },
    { w: 500, h: 1400 },
  ]) {
    const layout = arrange(cards, area)
    assert.equal(layout.pos.size, cards.length)
    assert.ok(!overlaps([...layout.pos.values()]), `${area.w}x${area.h}`)
    for (const b of layout.pos.values()) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= layout.width && b.y + b.h <= layout.height)
  }
  const desktop = arrange(cards, { w: 1500, h: 830 })
  assert.equal(desktop.form, "tile")
  assert.ok(desktop.k >= 0.85, `readable on a desktop window, got ${desktop.k}`)
  assert.equal(desktop.pos.get("S-0").w, TILE.w)
  assert.equal(desktop.pos.get("H-1").h, TILE.hypothesisH)
  assert.equal(
    arrange(
      cards.filter((c) => ["H-1", "Q-0", "Q-1"].includes(c.id)),
      { w: 1500, h: 830 },
    ).form,
    "full",
    "a few cards are shown in full",
  )
})

await test("a long column goes on beside itself when that shows the cards larger", () => {
  const wide = arrange(cards, { w: 4000, h: 500 })
  assert.ok(new Set([...Array(14).keys()].map((i) => wide.pos.get(`S-${i}`).x)).size > 1)
})

// S-1 > H-1 > Q-1 > D-1 > P-1 > R-1, S-2 > H-2 > Q-2 > D-2, and a paper section that draws on P-1.
const e = (from, to, rel) => ({ from, to, rel })
const edges = [e("S-1", "H-1"), e("H-1", "Q-1"), e("Q-1", "D-1"), e("D-1", "P-1"), e("P-1", "R-1"), e("S-2", "H-2"), e("H-2", "Q-2"), e("Q-2", "D-2"), e("P-1", "PS-1", "paper")]

await test("a focus is the lineage of the selection, or the paths between two cards of which one leads to the other", () => {
  assert.deepEqual([...focusSet(edges, ["Q-1"]).ids].sort(), ["D-1", "H-1", "P-1", "PS-1", "Q-1", "R-1", "S-1"])
  const path = focusSet(edges, ["P-1", "H-1"])
  assert.deepEqual([...path.ids].sort(), ["D-1", "H-1", "P-1", "Q-1"])
  assert.deepEqual(path.path, ["H-1", "P-1"])
  const two = focusSet(edges, ["H-1", "H-2"])
  assert.equal(two.path, undefined)
  assert.equal(two.ids.size, 11)
  assert.equal(focusSet(edges, []).ids.size, 0)
})

await test("the matrix says whether a record is joined to a hypothesis or a section by one line or through other records", () => {
  const nodes = [
    ["S-1", "source"],
    ["S-2", "source"],
    ["H-1", "hypothesis"],
    ["H-2", "hypothesis"],
    ["P-1", "product"],
    ["R-1", "section"],
    ["PS-1", "paper_section"],
  ].map(([id, col]) => ({ id, col }))
  const { cols, rows, relation } = correspondences(nodes, edges)
  assert.deepEqual(
    cols.map((g) => g.col),
    ["hypothesis", "section", "paper_section"],
  )
  assert.deepEqual(
    rows.map((g) => g.col),
    ["source", "product"],
  )
  assert.equal(relation("S-1", "H-1"), "direct")
  assert.equal(relation("S-1", "R-1"), "through")
  assert.equal(relation("P-1", "H-1"), "through")
  assert.equal(relation("P-1", "PS-1"), "direct")
  assert.equal(relation("S-2", "H-1"), "")
  assert.equal(relation("P-1", "H-2"), "")
})
