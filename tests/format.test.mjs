import assert from "node:assert/strict"
import { test } from "node:test"

import { cell, esc, formatValue, parseCsv } from "../src/study/format.ts"

await test("formatValue shows a value the way its column declares", () => {
  assert.equal(formatValue("0.315", { format: "0.0%" }), "31.5%")
  assert.equal(formatValue("1234567", { format: "#,##0" }), "1,234,567")
  assert.equal(formatValue("31.45", { format: "0.0" }), "31.5")
  assert.equal(formatValue("12", { unit: "ms" }), "12 ms")
  assert.equal(formatValue("53.48", { unit: "s", format: "0.0" }, { unit: false }), "53.5")
  assert.equal(formatValue("0.252", { unit: "ratio", format: "0.0%" }, { unit: false }), "25.2%")
  assert.equal(formatValue("n/a", { format: "0.0" }), "n/a")
  assert.equal(formatValue("2000"), "2000")
})

await test("parseCsv handles quotes, doubled quotes and newlines inside a field", () => {
  const { header, rows } = parseCsv('a,b\n"x, y","say ""hi"""\n"two\nlines",z\n')
  assert.deepEqual(header, ["a", "b"])
  assert.deepEqual(rows, [
    { a: "x, y", b: 'say "hi"' },
    { a: "two\nlines", b: "z" },
  ])
})

await test("study text can never become markup or break a table", () => {
  assert.equal(esc("<b>&"), "&lt;b&gt;&amp;")
  assert.equal(cell("a | b\nc"), "a &#124; b c")
})
