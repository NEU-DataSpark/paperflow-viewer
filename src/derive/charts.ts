import { esc, formatValue } from "../study/format.ts"
import type { Column } from "../study/types.ts"
import { num, wrapText } from "./text.ts"

// Bar charts that the viewer draws from the data table of a product. A chart shows the cells of the table as they are recorded; it adds no number of its own.

export interface BarChart {
  /** The measure column, for the heading. */
  column: Column
  svg: string
}

const MAX_ROWS = 24
const MAX_CHARTS = 4
const LABEL_W = 150
const BAR_W = 200
const VALUE_W = 70
const ROW_H = 22

const numeric = (text: string | undefined): number | undefined => (text !== undefined && text.trim() !== "" && Number.isFinite(Number(text)) ? Number(text) : undefined)

/**
 * One horizontal bar chart per measure column of the table (at most four), labelled by the first label column, else the first key column.
 * Nothing is drawn for a table with fewer than two or more than 24 rows, or for a column with a negative or non-numeric cell.
 */
export function barCharts(rows: readonly Record<string, string>[], columns: readonly Column[], key: readonly string[] = []): BarChart[] {
  if (rows.length < 2 || rows.length > MAX_ROWS) return []
  const labelColumn = columns.find((c) => c.role === "label" && rows.every((r) => numeric(r[c.name]) === undefined))?.name ?? key[0] ?? columns.find((c) => c.role === "key")?.name
  if (!labelColumn) return []
  const labels = rows.map((r) => r[labelColumn] ?? "")
  const charts: BarChart[] = []
  for (const column of columns.filter((c) => c.role === "measure")) {
    if (charts.length >= MAX_CHARTS) break
    const values = rows.map((r) => numeric(r[column.name]))
    if (values.some((v) => v === undefined || v < 0)) continue
    const max = Math.max(...(values as number[]))
    const height = rows.length * ROW_H + 8
    const width = LABEL_W + BAR_W + VALUE_W + 16
    const out: string[] = [
      `<svg class="pf-chart" xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(`${column.label ?? column.name} by ${labelColumn}`)}">`,
    ]
    rows.forEach((row, i) => {
      const y = 4 + i * ROW_H
      const value = values[i]!
      const w = max === 0 ? 0 : (value / max) * BAR_W
      out.push(`<text class="pf-chart-label" x="${LABEL_W}" y="${y + 15}" text-anchor="end">${esc(wrapText(labels[i]!, LABEL_W - 8, 1)[0] ?? "")}</text>`)
      out.push(`<rect class="pf-bar" x="${LABEL_W + 8}" y="${y + 3}" width="${num(Math.max(w, 0))}" height="${ROW_H - 8}" rx="2"/>`)
      out.push(`<text class="pf-chart-value" x="${num(LABEL_W + 8 + Math.max(w, 0) + 6)}" y="${y + 15}">${esc(formatValue(row[column.name] ?? "", column))}</text>`)
    })
    out.push("</svg>")
    charts.push({ column, svg: out.join("") })
  }
  return charts
}
