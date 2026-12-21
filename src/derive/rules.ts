import { esc } from "../study/format.ts"
import type { RuleTest } from "../study/types.ts"
import { num } from "./text.ts"

// Reads a recorded decision-rule test against the current data of its product, to show it. One test at a time: the viewer never combines tests into a verdict.
// The verdict of a hypothesis is the record that someone wrote; what is drawn here only shows how far the observed value is from the threshold of the rule.

export type Observation =
  | { state: "missing"; test: RuleTest; reason: string }
  | { state: "ambiguous"; test: RuleTest; rows: number }
  | { state: "observed"; test: RuleTest; value: string; number?: number; met?: boolean }

const numeric = (value: unknown): number | undefined => {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value)
  return undefined
}

/** Does the recorded `where` of a test select this row? Values are compared as text, as the CSV holds them. */
function matches(row: Record<string, string>, where: Record<string, unknown> | undefined): boolean {
  return Object.entries(where ?? {}).every(([column, expected]) => (row[column] ?? "") === String(expected))
}

/** The comparison of one recorded test, or undefined when the operator or the values cannot be compared. */
export function compare(op: string, value: string, expected: unknown): boolean | undefined {
  const a = numeric(value)
  switch (op) {
    case "not_null":
      return value !== ""
    case "==":
    case "!=": {
      const b = numeric(expected)
      const equal = a !== undefined && b !== undefined ? a === b : value === String(expected)
      return op === "==" ? equal : !equal
    }
    case ">":
    case ">=":
    case "<":
    case "<=": {
      const b = numeric(expected)
      if (a === undefined || b === undefined) return undefined
      return op === ">" ? a > b : op === ">=" ? a >= b : op === "<" ? a < b : a <= b
    }
    case "in":
      return Array.isArray(expected) ? expected.some((x) => (numeric(x) !== undefined && a !== undefined ? numeric(x) === a : String(x) === value)) : undefined
    case "between": {
      const [lo, hi] = Array.isArray(expected) ? [numeric(expected[0]), numeric(expected[1])] : []
      return a === undefined || lo === undefined || hi === undefined ? undefined : a >= lo && a <= hi
    }
    default:
      return undefined
  }
}

/** `rows` are the rows of the product's data table, or undefined when the product has none. */
export function observe(test: RuleTest, rows: readonly Record<string, string>[] | undefined): Observation {
  if (!rows) return { state: "missing", test, reason: `${test.product} has no data table to read` }
  const hits = rows.filter((r) => matches(r, test.where))
  if (hits.length === 0) return { state: "missing", test, reason: "no row matches the where of the test" }
  if (hits.length > 1) return { state: "ambiguous", test, rows: hits.length }
  const value = hits[0]![test.field]
  if (value === undefined) return { state: "missing", test, reason: `the table has no column ${test.field}` }
  return { state: "observed", test, value, number: numeric(value), met: compare(test.op, value, test.value) }
}

/** The check as it is written in the rule, for example `violations > 0`. */
export function checkText(test: RuleTest): string {
  if (test.op === "not_null") return `${test.field} is not null`
  if (test.op === "between" && Array.isArray(test.value)) return `${test.field} between ${test.value.join(" and ")}`
  if (test.op === "in" && Array.isArray(test.value)) return `${test.field} in {${test.value.join(", ")}}`
  return `${test.field} ${test.op} ${JSON.stringify(test.value ?? null)}`
}

export function whereText(test: RuleTest): string {
  const entries = Object.entries(test.where ?? {})
  return entries.length === 0 ? "all rows" : entries.map(([k, v]) => `${k} = ${String(v)}`).join(", ")
}

const W = 240
const H = 40
const X0 = 8
const X1 = W - 8
const AXIS = 24

/** A number line with the observed value and the threshold of the test; the part of the line that satisfies the test is shaded. Only for a numeric value and a numeric threshold. */
export function gauge(o: Observation): string | undefined {
  if (o.state !== "observed" || o.number === undefined) return undefined
  const { test } = o
  const thresholds =
    test.op === "between" && Array.isArray(test.value) ? [numeric(test.value[0]), numeric(test.value[1])] : ["==", "!=", ">", ">=", "<", "<="].includes(test.op) ? [numeric(test.value)] : []
  if (thresholds.length === 0 || thresholds.some((t) => t === undefined)) return undefined
  const marks = thresholds as number[]

  const all = [o.number, ...marks]
  let lo = Math.min(...all)
  let hi = Math.max(...all)
  if (lo === hi) {
    lo -= 1
    hi += 1
  }
  const pad = (hi - lo) * 0.15
  lo = lo >= 0 && lo - pad < 0 ? 0 : lo - pad
  hi += pad
  const at = (v: number) => X0 + ((v - lo) / (hi - lo)) * (X1 - X0)

  const out: string[] = []
  const label = `${o.value} against ${checkText(test)}${o.met === undefined ? "" : o.met ? ": met" : ": not met"}`
  out.push(`<svg class="pf-gauge" xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">`)
  const zone = (from: number, to: number) => `<rect class="pf-zone" x="${num(at(from))}" y="${AXIS - 8}" width="${num(Math.max(at(to) - at(from), 1))}" height="16" rx="2"/>`
  if (test.op === ">" || test.op === ">=") out.push(zone(marks[0]!, hi))
  else if (test.op === "<" || test.op === "<=") out.push(zone(lo, marks[0]!))
  else if (test.op === "between") out.push(zone(marks[0]!, marks[1]!))
  out.push(`<line class="pf-axis" x1="${X0}" y1="${AXIS}" x2="${X1}" y2="${AXIS}"/>`)
  for (const m of marks)
    out.push(
      `<line class="pf-threshold" x1="${num(at(m))}" y1="${AXIS - 11}" x2="${num(at(m))}" y2="${AXIS + 11}"/><text class="pf-tick" x="${num(at(m))}" y="${H - 2}" text-anchor="middle">${esc(String(m))}</text>`,
    )
  out.push(`<circle class="pf-value ${o.met === undefined ? "" : o.met ? "pf-met" : "pf-unmet"}" cx="${num(at(o.number))}" cy="${AXIS}" r="5"/>`)
  out.push("</svg>")
  return out.join("")
}
