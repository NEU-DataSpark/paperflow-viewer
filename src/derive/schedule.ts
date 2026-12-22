import { esc } from "../study/format.ts"
import type { ScheduleRow } from "../study/types.ts"
import { stageName } from "./map.ts"
import { num, wrapText } from "./text.ts"

// The schedule of a study as the viewer shows it: whether a stage is overdue or late, and the timeline of the planned and recorded work.
// The CLI never computes either, because its output must not depend on the day it runs. The viewer does, with the day it renders (`today`, a local YYYY-MM-DD),
// so every function here takes `today` as a parameter, and the same rows with the same `today` always give the same bytes.
// Dates are YYYY-MM-DD and compare as text.

export type DateState = "overdue" | "late" | "on time"

/** A stage with a due date: `overdue` when it is not finished and its due date is before `today`; `late` when it was finished after its due date; `on time` when it was finished on or before it. Undefined when there is nothing to compare. */
export function dateState(item: { finished: boolean; due?: string; finishedAt?: string }, today: string): DateState | undefined {
  if (!item.finished) return item.due !== undefined && item.due < today ? "overdue" : undefined
  if (item.due === undefined || item.finishedAt === undefined) return undefined
  return item.finishedAt > item.due ? "late" : "on time"
}

/** The local day of a date as YYYY-MM-DD: the `today` the viewer passes in when it renders. */
export function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

const DAY = 86400000
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** A YYYY-MM-DD date as a day number (UTC), or undefined for anything else. */
function dayOf(text: string | undefined): number | undefined {
  if (text === undefined || !DATE.test(text)) return undefined
  const day = Date.parse(`${text}T00:00:00Z`) / DAY
  return Number.isFinite(day) ? day : undefined
}

const isoOf = (day: number) => new Date(day * DAY).toISOString().slice(0, 10)

const LABEL_X = 8
const LABEL_W = 220
const PLOT_X = LABEL_W + 16
const PLOT_W = 640
const ROW_H = 26
const TOP = 8
const PAD_DAYS = 3

/**
 * The timeline of the stages that have a person or a date: one row each, a bar for the planned period (or a point when only one date is set), a bar for the recorded work
 * (from its start to its finish, or to today while it is open), a mark where it was finished, and a line for today. Undefined when no stage has anything to draw.
 */
export function timeline(rows: readonly ScheduleRow[], today: string): string | undefined {
  const dated = rows.filter((r) => r.assignee || r.start || r.due || r.started || r.finishedAt)
  const now = dayOf(today)
  if (dated.length === 0 || now === undefined) return undefined

  const days = dated.flatMap((r) => [dayOf(r.start), dayOf(r.due), dayOf(r.started), dayOf(r.finishedAt)]).filter((d): d is number => d !== undefined)
  const min = Math.min(now, ...days) - PAD_DAYS
  const max = Math.max(now, ...days) + PAD_DAYS
  const px = (day: number) => PLOT_X + ((day - min) / (max - min)) * PLOT_W
  const width = PLOT_X + PLOT_W + 16
  const axisY = TOP + dated.length * ROW_H + 4
  const height = axisY + 60

  const out: string[] = [
    `<svg class="pf-timeline" xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Timeline of the planned and recorded work of each stage">`,
  ]

  // Weekly ticks, or wider steps for a long span, so the axis never holds more than about eight labels.
  const step = 7 * Math.max(1, Math.ceil((max - min) / 7 / 8))
  for (let day = Math.ceil(min / step) * step; day <= max; day += step) {
    out.push(`<line class="pf-tl-grid" x1="${num(px(day))}" y1="${TOP}" x2="${num(px(day))}" y2="${axisY}"/>`)
    out.push(`<text class="pf-tl-tick" x="${num(px(day))}" y="${axisY + 14}" text-anchor="middle">${isoOf(day)}</text>`)
  }

  dated.forEach((r, i) => {
    const y = TOP + i * ROW_H
    const start = dayOf(r.start)
    const due = dayOf(r.due)
    const started = dayOf(r.started)
    const finished = dayOf(r.finishedAt)
    const state = dateState({ finished: r.state === "finished", due: r.due, finishedAt: r.finishedAt }, today)
    const stateClass = state === undefined ? "" : ` pf-tl-${state === "on time" ? "ontime" : state}`
    const name = `${r.hypothesis} ${stageName(r.stage)}`
    const label = wrapText(`${name}${r.assignee ? ` · ${r.assignee}` : ""}`, LABEL_W, 1)[0] ?? name
    const facts = [
      name,
      r.assignee ? `assignee ${r.assignee}` : "",
      r.start || r.due ? `planned ${r.start ?? "?"} to ${r.due ?? "?"}` : "",
      r.started ? `started ${r.started}` : "",
      r.finishedAt ? `finished ${r.finishedAt}${r.finishedBy.length > 0 ? ` by ${r.finishedBy.join(", ")}` : ""}` : "",
      state ?? "",
    ].filter(Boolean)
    out.push(`<g class="pf-tl-row"><title>${esc(facts.join(", "))}</title>`)
    if (i % 2 === 1) out.push(`<rect class="pf-tl-band" x="0" y="${num(y)}" width="${width}" height="${ROW_H}"/>`)
    out.push(`<text class="pf-tl-label${stateClass}" x="${LABEL_X}" y="${num(y + ROW_H / 2 + 4)}">${esc(label)}</text>`)

    // The planned period: a bar from start to due, or a point at the one date that is set.
    if (start !== undefined && due !== undefined)
      out.push(`<rect class="pf-tl-plan${stateClass}" x="${num(px(start))}" y="${num(y + 5)}" width="${num(Math.max(2, px(due) - px(start)))}" height="7" rx="1"/>`)
    else for (const day of [start, due]) if (day !== undefined) out.push(`<rect class="pf-tl-plan${stateClass}" x="${num(px(day))}" y="${num(y + 5)}" width="3" height="7"/>`)
    if (due !== undefined) out.push(`<line class="pf-tl-due" x1="${num(px(due))}" y1="${num(y + 3)}" x2="${num(px(due))}" y2="${num(y + ROW_H - 3)}"/>`)

    // The recorded work: from the start of the work to its finish, or to today while it is open.
    const end = finished ?? (r.state === "finished" ? undefined : now)
    if (started !== undefined && end !== undefined)
      out.push(
        `<rect class="pf-tl-work${finished === undefined ? " pf-tl-open" : ""}" x="${num(px(started))}" y="${num(y + 15)}" width="${num(Math.max(2, px(end) - px(started)))}" height="6" rx="1"/>`,
      )
    if (finished !== undefined) {
      const cx = px(finished)
      const cy = y + 18
      out.push(`<polygon class="pf-tl-done${stateClass}" points="${num(cx)},${num(cy - 5)} ${num(cx + 5)},${num(cy)} ${num(cx)},${num(cy + 5)} ${num(cx - 5)},${num(cy)}"/>`)
    }
    out.push("</g>")
  })

  out.push(`<line class="pf-tl-today" x1="${num(px(now))}" y1="${TOP}" x2="${num(px(now))}" y2="${axisY}"/>`)
  out.push(`<text class="pf-tl-today-label" x="${num(px(now))}" y="${axisY + 28}" text-anchor="middle">today ${esc(today)}</text>`)

  // A key of the classes, so the drawing reads without the page around it.
  const legend: [string, string, string][] = [
    ["rect", "pf-tl-plan", "planned"],
    ["rect", "pf-tl-work", "recorded work"],
    ["rect", "pf-tl-work pf-tl-open", "still open"],
    ["poly", "pf-tl-done pf-tl-ontime", "finished on time"],
    ["poly", "pf-tl-done pf-tl-late", "finished late"],
    ["rect", "pf-tl-plan pf-tl-overdue", "overdue"],
  ]
  const ky = axisY + 40
  let lx = LABEL_X
  for (const [shape, cls, text] of legend) {
    out.push(
      shape === "poly"
        ? `<polygon class="${cls}" points="${lx + 5},${ky - 5} ${lx + 10},${ky} ${lx + 5},${ky + 5} ${lx},${ky}"/>`
        : `<rect class="${cls}" x="${lx}" y="${ky - 4}" width="12" height="7" rx="1"/>`,
    )
    out.push(`<text class="pf-tl-legend" x="${lx + 18}" y="${ky + 3}">${esc(text)}</text>`)
    lx += 18 + text.length * 7 + 18
  }
  out.push("</svg>")
  return out.join("")
}
