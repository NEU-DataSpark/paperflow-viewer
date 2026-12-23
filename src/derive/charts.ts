import { esc, formatValue } from "../study/format.ts"
import type { ChartSpec, Column } from "../study/types.ts"

// Charts of the data table of a product. The viewer draws them in the browser with Chart.js (`public/charts.js`) from a description written into the
// page: the chart as the product declares it in `charts`, or, when it declares none, a default chosen from the shape of the table. A chart shows the
// cells as they are recorded; it adds no number of its own.

/** A chart ready for the page: the spec, the columns it names and the recorded cells of those columns. */
export interface ChartData {
  spec: ChartSpec
  /** True when the product declares the chart; false for a default the viewer chose. */
  declared: boolean
  columns: Pick<Column, "name" | "label" | "unit" | "type" | "format">[]
  rows: Record<string, string>[]
}

const MAX_ROWS = 500
const MAX_DEFAULT_ROWS = 60
const MAX_DEFAULT_CHARTS = 4
const MAX_SERIES_PER_CHART = 3

const isNumber = (text: string | undefined): boolean => text !== undefined && text.trim() !== "" && Number.isFinite(Number(text))

/** The columns a spec names, in the order they first appear. */
export function specColumns(spec: ChartSpec): string[] {
  const names = [spec.x.column, spec.series, spec.size, ...spec.y.flatMap((y) => [y.column, y.low, y.high])]
  return [...new Set(names.filter((n): n is string => typeof n === "string" && n !== ""))]
}

function withData(spec: ChartSpec, declared: boolean, rows: readonly Record<string, string>[], columns: readonly Column[]): ChartData {
  const names = specColumns(spec)
  // `where` keeps the rows whose cells read as the values it gives, as a test of a decision rule does.
  const where = Object.entries(spec.where ?? {})
  const kept = rows.filter((r) => where.every(([column, value]) => r[column] === String(value)))
  return {
    spec,
    declared,
    columns: names.map((name) => {
      const c = columns.find((col) => col.name === name)
      return { name, label: c?.label, unit: c?.unit, type: c?.type, format: c?.format }
    }),
    rows: kept.slice(0, MAX_ROWS).map((r) => Object.fromEntries(names.map((n) => [n, r[n] ?? ""]))),
  }
}

/**
 * Default charts for a table that declares none. The x axis is the first key column (else the first label column). When every x value is a number
 * the measures are drawn as lines on a linear axis, because the setting has an order; otherwise as bars. With a second key column, its values become
 * the series. Measures that share a unit share a chart (at most three per chart, at most four charts). Nothing is drawn for fewer than two or more
 * than 60 rows.
 */
export function defaultCharts(rows: readonly Record<string, string>[], columns: readonly Column[], key: readonly string[] = []): ChartSpec[] {
  if (rows.length < 2 || rows.length > MAX_DEFAULT_ROWS) return []
  const keys = key.length > 0 ? key : columns.filter((c) => c.role === "key").map((c) => c.name)
  const x = keys[0] ?? columns.find((c) => c.role === "label")?.name
  if (!x) return []
  const series = keys.length === 2 ? keys[1] : undefined
  if (keys.length > 2) return []
  const ordered = rows.every((r) => isNumber(r[x]))
  const measures = columns.filter((c) => c.role === "measure" && rows.some((r) => isNumber(r[c.name])) && rows.every((r) => r[c.name] === undefined || r[c.name]!.trim() === "" || isNumber(r[c.name])))
  // One series column times several measures would crowd a chart: then each measure gets its own chart.
  const groups: Column[][] = []
  for (const m of measures) {
    const group = series ? undefined : groups.find((g) => g[0]!.unit === m.unit && g.length < MAX_SERIES_PER_CHART)
    if (group) group.push(m)
    else groups.push([m])
  }
  const xColumn = columns.find((c) => c.name === x)
  const xLabel = xColumn?.label ?? x
  return groups.slice(0, MAX_DEFAULT_CHARTS).map((group) => {
    const names = group.map((m) => m.label ?? m.name)
    const title = `${names.join(", ")} by ${xLabel}${series ? ` and ${columns.find((c) => c.name === series)?.label ?? series}` : ""}`
    return {
      id: `default-${group.map((m) => m.name).join("-")}`,
      type: ordered ? "line" : "bar",
      intent: ordered ? "trend" : "comparison",
      title,
      alt: `${title}, one ${ordered ? "point" : "bar"} per recorded row.`,
      x: { column: x, scale: ordered ? "linear" : "category", label: xLabel },
      y: group.map((m) => ({ column: m.name, label: m.label })),
      series,
      axes: { y: { label: group.length === 1 ? (group[0]!.label ?? group[0]!.name) : group[0]!.unit } },
      references: [],
    } satisfies ChartSpec
  })
}

/** The charts of a product: the ones it declares, or the defaults for its table. */
export function productChartData(declared: readonly ChartSpec[] | undefined, rows: readonly Record<string, string>[], columns: readonly Column[], key: readonly string[] = []): ChartData[] {
  if (declared && declared.length > 0) return declared.map((spec) => withData(spec, true, rows, columns))
  return defaultCharts(rows, columns, key).map((spec) => withData(spec, false, rows, columns))
}

/**
 * The figure of one chart: a canvas that `public/charts.js` fills, the chart description in `data-chart`, and the alt text as a caption so the chart
 * says what it shows without the picture. One line of HTML, so the Markdown around it is not broken.
 */
export function chartFigure(chart: ChartData): string {
  const { spec } = chart
  const note = [spec.alt, spec.interval ? `Interval: ${spec.interval}.` : "", chart.declared ? "" : "Default chart: the product declares no charts."].filter(Boolean).join(" ")
  return (
    `<figure class="pf-figure pf-chartjs-fig" id="chart-${esc(spec.id)}"><figcaption>${esc(spec.title)}</figcaption>` +
    `<div class="pf-chartjs" data-chart="${esc(JSON.stringify(chart))}"><canvas role="img" aria-label="${esc(spec.alt)}"></canvas></div>` +
    `<p class="pf-chart-alt">${esc(note)}</p></figure>`
  )
}

/** Rows shown beside a chart in its card. A longer table stays readable in the full data table of the page. */
const CARD_ROWS = 30

/**
 * A chart with the values it draws: the figure, and beside it the recorded cells of the columns the chart names, one row per drawn row (a row with no
 * measure the chart draws is left out), and its reference lines with their recorded values. Each row carries its x and series value, so
 * `public/charts.js` lights the row of a hovered mark and the mark of a hovered row. The reading (`alt`) sits right under the title. One line of HTML.
 */
export function chartCard(chart: ChartData): string {
  const { spec } = chart
  // The series first, then x, then what is measured: a row reads as "for this series, at this x, these values".
  const names = specColumns(spec).sort((a, b) => Number(b === spec.series) - Number(a === spec.series))
  const measures = spec.y.map((y) => y.column)
  const column = (name: string) => chart.columns.find((c) => c.name === name)
  const drawn = chart.rows.filter((r) => measures.some((m) => isNumber(r[m])))
  const shown = drawn.slice(0, CARD_ROWS)
  const numeric = (n: string) => shown.length > 0 && shown.every((r) => (r[n] ?? "").trim() === "" || isNumber(r[n]))
  const head = names.map((n) => `<th scope="col"${numeric(n) ? ' class="pf-num"' : ""} title="${esc(n)}">${esc(column(n)?.label ?? n)}</th>`).join("")
  const body = shown
    .map((r) => {
      const attrs = ` data-x="${esc(r[spec.x.column] ?? "")}"${spec.series ? ` data-series="${esc(r[spec.series] ?? "")}"` : ""}`
      return `<tr${attrs}>${names.map((n) => `<td${isNumber(r[n]) ? ' class="pf-num"' : ""}>${esc(formatValue(r[n] ?? "", column(n)))}</td>`).join("")}</tr>`
    })
    .join("")
  const yColumn = (axis: string) => column(spec.y.find((y) => (y.axis ?? "y") === axis)?.column ?? "")
  const refs = (spec.references ?? []).map((r) => {
    const value = r.axis === "x" ? formatValue(String(r.value), column(spec.x.column)) : formatValue(String(r.value), yColumn(r.axis))
    return `<li><span class="pf-figcard-ref" aria-hidden="true"></span>${esc(r.label)} <span class="pf-figcard-at">at ${esc(r.axis)} = ${esc(value)}</span></li>`
  })
  const more = drawn.length > shown.length ? `<p class="pf-figcard-more">${shown.length} of ${drawn.length} drawn rows; every row is in the data table below.</p>` : ""
  const notes = [spec.interval ? `Interval: ${spec.interval}.` : "", chart.declared ? "" : "Default chart: the product declares no charts."].filter(Boolean).join(" ")
  return (
    `<figure class="pf-figure pf-chartjs-fig pf-figcard not-content" id="chart-${esc(spec.id)}">` +
    `<figcaption><span class="pf-figcard-title">${esc(spec.title)}</span><span class="pf-figcard-read">${esc(spec.alt)}</span></figcaption>` +
    `<div class="pf-figcard-body">` +
    `<div class="pf-chartjs" data-chart="${esc(JSON.stringify(chart))}"><canvas role="img" aria-label="${esc(spec.alt)}"></canvas></div>` +
    `<div class="pf-figcard-data"><p class="pf-figcard-label">Values drawn</p>` +
    (shown.length > 0 ? `<div class="pf-figcard-scroll"><table class="pf-figtable"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>` : `<p>No recorded value to draw.</p>`) +
    more +
    (refs.length > 0 ? `<p class="pf-figcard-label">Reference lines</p><ul class="pf-figcard-refs">${refs.join("")}</ul>` : "") +
    `</div></div>` +
    (notes ? `<p class="pf-chart-alt">${esc(notes)}</p>` : "") +
    `</figure>`
  )
}
