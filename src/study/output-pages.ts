import { cell, esc } from "./format.ts"
import { badge, note, slug, table, type Context, type HeaderLink, type Page } from "./pages.ts"
import { paperStatus, pdfUrl } from "./paper-pages.ts"
import { draftReasons } from "./poster-sheet.ts"
import type { PaperModel, PosterModel } from "./types.ts"

// The one place that lists what a reader takes away from a study: the report, the presentation, the papers and the posters, with the state each is in.
// It links and states; nothing of a document is copied here. The same documents are the links in the header (src/components/SocialIcons.astro).
// This file and pages.ts import each other; nothing here runs before pages.ts has loaded.

const paperUrl = (ctx: Context, paper: PaperModel, part = "") => ctx.url(`papers/${paper.slug}${part ? `/${part}` : ""}`)
const posterUrl = (ctx: Context, poster: PosterModel, part = "") => ctx.url(`posters/${slug(poster.slug)}${part ? `/${part}` : ""}`)
const newTab = `target="_blank" rel="noopener"`

/** The documents the header links to. One paper or poster is linked itself; several are linked to their table on the outputs page. */
function headerLinks(ctx: Context): HeaderLink[] {
  const { papers, posters } = ctx.model
  const links: HeaderLink[] = []
  const [paper] = papers
  if (papers.length > 1) links.push({ label: "Papers", href: `${ctx.url("outputs")}#papers` })
  else if (paper?.pdf && "file" in paper.pdf) links.push({ label: "Paper PDF", title: paper.title, href: pdfUrl(ctx, paper, paper.pdf.version), newTab: true })
  else if (paper) links.push({ label: "Paper", title: paper.title, href: paperUrl(ctx, paper, "read") })
  const [poster] = posters
  if (posters.length > 1) links.push({ label: "Posters", href: `${ctx.url("outputs")}#posters` })
  else if (poster) links.push({ label: "Poster", title: poster.status.poster.title.replaceAll("`", ""), href: posterUrl(ctx, poster, "sheet"), newTab: true })
  links.push({ label: "Report", href: ctx.url("report") }, { label: "Presentation", href: ctx.url("presentation") }, { label: "Outputs", href: ctx.url("outputs") })
  return links
}

function pdfCell(ctx: Context, paper: PaperModel): string {
  const { pdf } = paper
  if (!pdf) return "-"
  if ("reason" in pdf) return `No PDF yet: ${cell(pdf.reason)}`
  const url = pdfUrl(ctx, paper, pdf.version)
  return `<a href="${url}" ${newTab}>Open</a> · <a href="${url}" download="${paper.slug}.pdf">Download</a>`
}

function paperRows(ctx: Context): string[] {
  const { papers, paperProblems } = ctx.model
  const out: string[] = ["## Papers", ""]
  if (paperProblems.length > 0) out.push(note("danger", "A paper cannot be read.", `The reason is on the <a href="${ctx.url("papers")}">Papers</a> page.`), "")
  if (papers.length === 0) return [...out, "_No paper has been read yet._", ""]
  return [
    ...out,
    table(
      ["Paper", "Full text", "Typeset PDF", "Snapshot", "Reviews pending"],
      papers.map((p) => [
        `<a href="${paperUrl(ctx, p)}">${cell(p.title)}</a>`,
        `<a href="${paperUrl(ctx, p, "read")}">Read</a>`,
        pdfCell(ctx, p),
        p.snapshot ? `${cell(p.snapshot)}${p.changedSinceSnapshot.length > 0 ? ` ${badge("changed")}` : ""}` : "none",
        String(paperStatus(p).pending),
      ]),
    ),
    "",
  ]
}

function posterRows(ctx: Context): string[] {
  const { posters, posterProblems } = ctx.model
  const out: string[] = ["## Posters", ""]
  if (posterProblems.length > 0) out.push(note("danger", "A poster cannot be read.", `The reason is on the <a href="${ctx.url("posters")}">Posters</a> page.`), "")
  if (posters.length === 0) return [...out, "_No poster has been read yet._", ""]
  return [
    ...out,
    table(
      ["Poster", "Sheet", "Snapshot", "State"],
      posters.map((p) => [
        `<a href="${posterUrl(ctx, p)}">${cell(p.status.poster.title.replaceAll("`", ""))}</a>`,
        `<a href="${posterUrl(ctx, p, "sheet")}" ${newTab}>Open to print</a>`,
        cell(p.status.snapshot ?? "none"),
        badge(draftReasons(p).length === 0 ? "snapshot ok" : "draft"),
      ]),
    ),
    "",
  ]
}

export function outputsPage(ctx: Context): Page {
  const sections = ctx.of("section").length
  const body = [
    "What a reader takes away from this study, and the state each part is in.",
    "",
    "## Study",
    "",
    `- <a href="${ctx.url("report")}">Report</a>: ${sections} report ${sections === 1 ? "section" : "sections"}, with numbers read from the products`,
    `- <a href="${ctx.url("presentation")}">Presentation</a>: ${esc(ctx.model.info.title)}, introduced on one page`,
    "",
    ...paperRows(ctx),
    ...posterRows(ctx),
  ]
  return { id: "outputs", title: "Outputs", label: "All outputs", order: 0, body: body.join("\n"), layout: "reading", links: headerLinks(ctx) }
}
