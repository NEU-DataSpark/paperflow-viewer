import { cell, esc } from "./format.ts"
import { badge, clip, code, demote, note, prose, slug, table, type Context, type Page } from "./pages.ts"
import type { HypothesisData, Obj, PaperModel, PaperSection, ProductData, SectionData } from "./types.ts"

// The pages of the papers that draw on the study, built like the pages of the study: an index, one page per paper, and one page per part of it.
//   papers/index              every paper, and the papers that could not be read
//   papers/<paper>/index      the paper: its claim, the studies it draws on, its sections, scope, issues, snapshots
//   papers/<paper>/<ps-id>    one section: where its text comes from, what it answers and uses, and the text, with numbers and citations read from the study
//   papers/<paper>/reviews    the review comments
//   papers/<paper>/materials  what the paper takes from the studies, sorted by role
// A paper never changes the study and the viewer never changes the paper: the pages arrange what the records say.
// This file and pages.ts import each other; nothing here runs before pages.ts has loaded.

const path = (paper: PaperModel, part?: string) => `papers/${paper.slug}${part ? `/${slug(part)}` : ""}`
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** `alias:ID` as a link to the object in the mounted study. Another alias is a study that is not attached, and an ID the study does not have has no page: both stay as plain text. */
function ref(ctx: Context, paper: PaperModel, text: string): string {
  const colon = text.indexOf(":")
  if (colon > 0 && paper.mounted.includes(text.slice(0, colon))) return ctx.link(text.slice(colon + 1))
  const section = paper.sections.find((s) => s.id === text)
  return section ? `[${esc(section.id)}](${ctx.url(path(paper, section.id))})` : code(text)
}
const refs = (ctx: Context, paper: PaperModel, items: readonly string[]) => (items.length > 0 ? items.map((r) => ref(ctx, paper, r)).join(", ") : "-")

/** A paper writes `{{cite:assoc:S-001}}` and `{{cell:assoc:P-001#key@column}}`, with the alias its PAPER.yaml gives the study. The report of the study writes the same markers without it. */
const unalias = (paper: PaperModel, text: string) => paper.mounted.reduce((t, alias) => t.replaceAll(`{{cite:${alias}:`, "{{cite:").replaceAll(`{{cell:${alias}:`, "{{cell:"), text)

const stateBadges = (s: PaperSection) => `${badge(s.written ? "written" : "not written")}${s.changed ? ` ${badge("changed")}` : ""}`

const where = (ctx: Context, paper: PaperModel, s: PaperSection) =>
  s.content === "own"
    ? "Its own text"
    : s.content === "override"
      ? `Its own text, replacing ${s.from ? ref(ctx, paper, s.from) : "a report section"}`
      : `${s.from ? ref(ctx, paper, s.from) : "A report section"}, as it is`

function paperStatus(paper: PaperModel) {
  const errors = paper.issues.filter((i) => i.severity === "error").length
  const pending = paper.reviews.filter((r) => r.disposition === "pending").length
  return { errors, warnings: paper.issues.length - errors, pending }
}

// --- One section -----------------------------------------------------------------------------------------------------------------------------

/** The text of a report section that a paper section takes as it is: its opening, its text and a line for each product. Numbers are read from the products of the study, as on the report page. */
async function reportText(ctx: Context, paper: PaperModel, s: PaperSection, figures: Map<string, { ref: string; recorded: string; shown: string }>): Promise<string[]> {
  const colon = s.from?.indexOf(":") ?? -1
  const id = s.from && colon > 0 && paper.mounted.includes(s.from.slice(0, colon)) ? s.from.slice(colon + 1) : undefined
  const section = id ? (ctx.byId.get(id) as Obj<SectionData> | undefined) : undefined
  if (!section) return [note("caution", "The report section is not available.", `${esc(s.from ?? "No report section")} is not in the attached study, so its text cannot be shown here.`)]
  const out: string[] = []
  if (section.data.opening) out.push(`**${(await prose(ctx, section.data.opening, figures)).trim()}**`, "")
  for (const block of section.data.blocks ?? []) {
    if (block.text) out.push(demote(await prose(ctx, ctx.model.report.text.get(block.text) ?? "", figures)), "")
    else if (block.product) {
      const product = ctx.byId.get(block.product) as Obj<ProductData> | undefined
      out.push(`_${ctx.link(block.product)}${product?.data.envelope?.title ? `: ${esc(product.data.envelope.title)}` : ""}_`, "")
    }
  }
  return out
}

async function sectionPage(ctx: Context, paper: PaperModel, s: PaperSection, order: number): Promise<Page> {
  const figures = new Map<string, { ref: string; recorded: string; shown: string }>()
  const out: string[] = []
  if (s.changed)
    out.push(
      note(
        "caution",
        "Changed since the snapshot.",
        `The text of ${esc(s.id)} or something it draws on changed since snapshot ${esc(paper.snapshot ?? "")}. Take a new snapshot when the change is meant.`,
      ),
      "",
    )
  out.push(
    table(
      ["Field", "Value"],
      [
        ["Kind", code(s.kind)],
        ["State", stateBadges(s)],
        ["Text", where(ctx, paper, s)],
        ["Answers", refs(ctx, paper, s.answers)],
        ["Uses", refs(ctx, paper, s.uses)],
      ],
    ),
    "",
  )
  const hypotheses = s.answers.flatMap((a) => {
    const colon = a.indexOf(":")
    const o = colon > 0 && paper.mounted.includes(a.slice(0, colon)) ? (ctx.byId.get(a.slice(colon + 1)) as Obj<HypothesisData> | undefined) : undefined
    return o?.kind === "hypothesis" ? [o] : []
  })
  if (hypotheses.length > 0) {
    out.push("## Hypotheses answered here", "", "With the verdicts the study records. The paper does not judge them.", "")
    for (const h of hypotheses)
      out.push(`- ${ctx.link(h.id)} ${esc(h.data.title)}: ${badge(h.data.verdict?.status ?? "untested")}${h.data.verdict?.judged_by ? ` judged by ${esc(h.data.verdict.judged_by)}` : ""}`)
    out.push("")
  }
  out.push("## Text", "")
  if (s.content === "report") out.push(...(await reportText(ctx, paper, s, figures)))
  else {
    const own = paper.text.get(s.anchor ?? s.id.toLowerCase())
    out.push(own ? demote(await prose(ctx, unalias(paper, own), figures)) : "_This section has no text yet._", "")
  }
  if (figures.size > 0) {
    out.push("## Numbers in this section", "", "Each number with the cell it was read from. Run the command to see the chain behind it: product, data, rule, hypothesis and source.", "")
    out.push(
      table(
        ["Cell", "Shown as", "Recorded value", "Trace it"],
        [...figures.values()].sort((a, b) => (a.ref < b.ref ? -1 : 1)).map((f) => [code(f.ref), cell(f.shown), cell(f.recorded), code(`paperflow trace '${f.ref}'`)]),
      ),
      "",
    )
  }
  return { id: path(paper, s.id), title: `${s.id} ${s.title}`, label: `${s.id} ${clip(s.title, 60)}`, order, body: out.join("\n") }
}

// --- The paper -------------------------------------------------------------------------------------------------------------------------------

function paperPage(ctx: Context, paper: PaperModel): Page {
  const { errors, warnings, pending } = paperStatus(paper)
  const out: string[] = []
  out.push(
    `<p class="pf-counts">Paper <code>${esc(paper.name)}</code>${paper.venue ? `, for ${esc(paper.venue)}` : ""}${paper.language ? `, written in ${esc(paper.language)}` : ""}.</p>`,
    "",
    `<p class="pf-status">${badge(errors === 0 ? "valid" : "invalid")} ${errors} errors, ${warnings} warnings · ${badge(paper.snapshot ? (paper.changedSinceSnapshot.length > 0 ? "changed" : "snapshot ok") : "no snapshot")} ${
      paper.snapshot ? `snapshot ${esc(paper.snapshot)}${paper.changedSinceSnapshot.length > 0 ? `, ${paper.changedSinceSnapshot.length} sections changed since` : ""}` : "none taken yet"
    } · ${badge(pending === 0 ? "no pending reviews" : "pending")} ${count(pending, "review")} pending</p>`,
    "",
  )
  if (paper.claim) out.push("## Main claim", "", `> ${esc(paper.claim)}`, "")

  out.push("## Studies it draws on", "", "A reference in the paper is `alias:ID`. Only the attached study can be followed from here.", "")
  out.push(
    table(
      ["Alias", "Path", "In this viewer"],
      Object.entries(paper.studies)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([alias, p]) => [code(alias), code(p), paper.mounted.includes(alias) ? `The attached study, [${esc(ctx.model.info.title)}](${ctx.url("")})` : "Not attached"]),
    ),
    "",
  )

  out.push("## Sections", "")
  out.push(
    table(
      ["Section", "Title", "Kind", "Text", "Answers", "State"],
      paper.sections.map((s) => [`[${esc(s.id)}](${ctx.url(path(paper, s.id))})`, cell(s.title), code(s.kind), where(ctx, paper, s), refs(ctx, paper, s.answers), stateBadges(s)]),
    ),
    "",
  )

  out.push("## Scope", "", "The hypotheses of the study that the paper reports, and why any is left out. The roles and reasons are the paper's own records.", "")
  const hypothesisOf = (r: string) => {
    const colon = r.indexOf(":")
    return colon > 0 && paper.mounted.includes(r.slice(0, colon)) ? (ctx.byId.get(r.slice(colon + 1)) as Obj<HypothesisData> | undefined) : undefined
  }
  out.push(
    table(
      ["Reference", "Title", "Role or reason", "Recorded verdict"],
      [
        ...paper.selected.map((e) => [ref(ctx, paper, e.ref), cell(hypothesisOf(e.ref)?.data.title), code(e.role), badge(hypothesisOf(e.ref)?.data.verdict?.status ?? "untested")]),
        ...paper.excluded.map((e) => [ref(ctx, paper, e.ref), cell(hypothesisOf(e.ref)?.data.title), `excluded: ${cell(e.reason)}`, badge(hypothesisOf(e.ref)?.data.verdict?.status ?? "untested")]),
      ],
    ),
    "",
  )
  if (paper.unaccounted.length > 0) out.push(note("caution", "Not accounted for.", `${paper.unaccounted.map((r) => ref(ctx, paper, r)).join(", ")} are neither selected nor excluded.`), "")

  out.push(
    "## More",
    "",
    `- [Review comments](${ctx.url(path(paper, "reviews"))}): ${count(paper.reviews.length, "comment")}, ${pending} pending`,
    `- [Materials](${ctx.url(path(paper, "materials"))}): ${count(paper.materials.length, "item")} taken from the studies`,
    "",
  )
  if (paper.snapshots.length > 0)
    out.push(
      "## Snapshots",
      "",
      `${paper.snapshots.map((v) => (v === paper.snapshot ? `**${esc(v)}** (latest)` : esc(v))).join(", ")}. A snapshot records the hash of every object and section text the paper uses, so a later change shows up as "changed".`,
      "",
    )
  if (paper.issues.length > 0) {
    out.push("## Issues", "")
    out.push(
      table(
        ["Severity", "Code", "Object", "Message"],
        paper.issues.map((i) => [badge(i.severity), code(i.code), i.id ? ref(ctx, paper, i.id) : "-", cell(i.message)]),
      ),
      "",
    )
  }
  return { id: `${path(paper)}/index`, title: paper.title, label: "Overview", description: paper.claim, order: 0, body: out.join("\n") }
}

function reviewsPage(ctx: Context, paper: PaperModel, order: number): Page {
  const body =
    paper.reviews.length === 0
      ? "_No review comments yet._"
      : table(
          ["Comment", "On", "Reviewer", "Gist", "Concerns", "Disposition", "Response", "Changes", "Resolved in"],
          paper.reviews.map((r) => [
            code(r.id),
            cell(r.on ?? "-"),
            cell(r.label ?? "-"),
            cell(r.gist),
            refs(ctx, paper, r.concerns),
            badge(r.disposition),
            cell(r.response ?? "-"),
            refs(ctx, paper, r.changes),
            cell(r.resolved_in ?? "-"),
          ]),
        )
  return {
    id: path(paper, "reviews"),
    title: `Review comments on ${paper.title}`,
    label: "Reviews",
    order,
    body: `A comment is the paper's own record: what a reviewer raised, what was done and where.\n\n${body}`,
  }
}

function materialsPage(ctx: Context, paper: PaperModel, order: number): Page {
  const roles = ["claim", "evidence", "method", "background", "limits", "dropped"]
  const out: string[] = ["What the paper takes from the studies, sorted by the role it plays in the paper. Nothing here is copied: each item points into the study.", ""]
  if (paper.materials.length === 0) out.push("_No materials sorted yet._")
  for (const role of [...roles, ...new Set(paper.materials.map((m) => m.role).filter((r) => !roles.includes(r)))]) {
    const items = paper.materials.filter((m) => m.role === role)
    if (items.length === 0) continue
    out.push(
      `## ${role[0]!.toUpperCase()}${role.slice(1)}`,
      "",
      table(
        ["Reference", "Note"],
        items.map((m) => [ref(ctx, paper, m.ref), cell(m.note ?? "-")]),
      ),
      "",
    )
  }
  return { id: path(paper, "materials"), title: `Materials of ${paper.title}`, label: "Materials", order, body: out.join("\n") }
}

// --- Entry point -----------------------------------------------------------------------------------------------------------------------------

function indexPage(ctx: Context): Page {
  const { papers, paperProblems } = ctx.model
  const out: string[] = [
    "A paper is a document that draws on one or more studies. It sits beside them, never writes to them, and has its own sections, scope and review comments. The papers are found in `papers/` of the study and in the folders of `PAPER_DIRS`.",
    "",
  ]
  for (const p of paperProblems) out.push(note("danger", "A paper cannot be read.", `${code(p.dir)}<br>${esc(p.message).replace(/\n/g, "<br>")}`), "")
  if (papers.length === 0 && paperProblems.length === 0) out.push("_No papers yet. This list updates when a folder with a `PAPER.yaml` appears._")
  else if (papers.length > 0)
    out.push(
      table(
        ["Paper", "Title", "Sections written", "Snapshot", "Reviews pending", "Issues"],
        papers.map((p) => {
          const { errors, warnings, pending } = paperStatus(p)
          return [
            `[${esc(p.name)}](${ctx.url(path(p))})`,
            cell(p.title),
            `${p.sections.filter((s) => s.written).length} of ${p.sections.length}`,
            cell(p.snapshot ?? "none"),
            String(pending),
            `${errors} errors, ${warnings} warnings`,
          ]
        }),
      ),
    )
  return { id: "papers/index", title: "Papers", label: "All papers", order: 0, body: out.join("\n") }
}

/** Every page of every paper, and the index of papers. */
export async function paperPages(ctx: Context): Promise<Page[]> {
  const pages: Page[] = [indexPage(ctx)]
  for (const paper of ctx.model.papers) {
    pages.push(paperPage(ctx, paper))
    let order = 1
    for (const s of paper.sections) pages.push(await sectionPage(ctx, paper, s, order++))
    pages.push(reviewsPage(ctx, paper, order++), materialsPage(ctx, paper, order))
  }
  return pages
}
