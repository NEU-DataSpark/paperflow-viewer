import { cell, esc } from "./format.ts"
import { badge, code, note, slug, table, type Context, type Page } from "./pages.ts"
import { draftReasons } from "./poster-sheet.ts"
import type { PosterModel } from "./types.ts"

// The pages of the posters in the site menu: an index, and one page per poster with its state and a link to the sheet.
// The sheet itself is a page of its own (src/pages/posters/[poster]/sheet.astro), without the site around it, so it prints at its size.
// This file and pages.ts import each other; nothing here runs before pages.ts has loaded.

const path = (poster: PosterModel) => `posters/${slug(poster.slug)}`

function posterPage(ctx: Context, poster: PosterModel, order: number): Page {
  const { status } = poster
  const header = status.poster
  const draft = draftReasons(poster)
  const format = header.format ? `${header.format.width} × ${header.format.height} ${header.format.unit}` : "36 × 24 in"
  const out: string[] = [
    `<p class="pf-counts">Poster <code>${esc(header.name)}</code>${header.event ? `, for ${esc(header.event)}` : ""}, ${esc(format)}.</p>`,
    "",
    `<p class="pf-status">${badge(status.errors === 0 ? "valid" : "invalid")} ${status.errors} errors, ${status.warnings} warnings · ${badge(draft.length === 0 ? "snapshot ok" : "draft")} ${
      status.snapshot ? `snapshot ${esc(status.snapshot)}` : "no snapshot"
    }</p>`,
    "",
    `<p><a href="${ctx.url(`${path(poster)}/sheet`)}" target="_blank" rel="noopener"><strong>Open the poster</strong></a>. Print it there, or save it as PDF, at its own size without margins.</p>`,
    "",
  ]
  if (draft.length > 0) out.push(note("caution", "The sheet is marked as a draft.", `${esc(draft.join("; "))}.`), "")
  out.push("## Panels", "")
  out.push(
    table(
      ["Panel", "Blocks"],
      status.panels.map((p, i) => [`${i + 1}. ${cell(p.title)}`, String(p.blocks.length)]),
    ),
    "",
  )
  if (poster.issues.length > 0) {
    out.push("## Issues", "")
    out.push(
      table(
        ["Severity", "Code", "Where", "Message"],
        poster.issues.map((i) => [badge(i.severity), code(i.code), i.id ? code(i.id) : "-", cell(i.message)]),
      ),
      "",
    )
  }
  // The title is shown as written, without the backticks that keep a name with digits out of the number rule.
  const title = header.title.replaceAll("`", "")
  return { id: `${path(poster)}/index`, title, label: header.name, order, body: out.join("\n"), poster }
}

function indexPage(ctx: Context): Page {
  const { posters, posterProblems } = ctx.model
  const out: string[] = ["A poster is one sheet that shows a chosen part of one or more studies (`paperflow poster`). Each has its own folder and never changes a study.", ""]
  for (const p of posterProblems) out.push(note("danger", "A poster cannot be read.", `${code(p.dir)}<br>${esc(p.message).replace(/\n/g, "<br>")}`), "")
  if (posters.length === 0 && posterProblems.length === 0) out.push("_No posters yet. This list updates when a folder with a `POSTER.yaml` appears in `posters/`._")
  else if (posters.length > 0)
    out.push(
      table(
        ["Poster", "Title", "Panels", "Snapshot", "Issues"],
        posters.map((p) => [
          `[${esc(p.status.poster.name)}](${ctx.url(path(p))})`,
          cell(p.status.poster.title.replaceAll("`", "")),
          String(p.status.panels.length),
          cell(p.status.snapshot ?? "none"),
          `${p.status.errors} errors, ${p.status.warnings} warnings`,
        ]),
      ),
    )
  return { id: "posters/index", title: "Posters", label: "All posters", order: 0, body: out.join("\n") }
}

/** The index of posters and one page per poster. */
export function posterPages(ctx: Context): Page[] {
  return [indexPage(ctx), ...ctx.model.posters.map((poster, i) => posterPage(ctx, poster, i + 1))]
}
