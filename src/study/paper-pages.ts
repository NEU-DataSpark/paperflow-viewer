import { cell, esc } from "./format.ts"
import { badge, clip, code, demote, note, productBlock, prose, reportBlocks, slug, table, type Context, type Page } from "./pages.ts"
import type { HypothesisData, Obj, PaperChange, PaperModel, PaperReview, PaperRevision, PaperRevisionItem, PaperSection, ProductData, SectionData, SourceData } from "./types.ts"

// The pages of the papers that draw on the study, built like the pages of the study: an index, one page per paper, and one page per part of it.
//   papers/index              every paper, and the papers that could not be read
//   papers/<paper>/index      the paper: its claim, the studies it draws on, its sections, scope, issues, snapshots
//   papers/<paper>/read       the full text: every section in the order of the outline, numbered citations and a list of references, ready to print
//   papers/<paper>/<ps-id>    one section: where its text comes from, what it answers and uses, and the text, with numbers and citations read from the study
//   papers/<paper>/reviews    the review comments
//   papers/<paper>/history    the snapshots, the comments on each and the revisions between them, as `paperflow paper status` reports them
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

/** The products an own text shows after the text, in its order. A product of a study that is not attached cannot be drawn here and is named instead. */
async function ownBlocks(ctx: Context, paper: PaperModel, s: PaperSection): Promise<string[]> {
  const out: string[] = []
  for (const block of s.blocks) {
    const colon = block.product.indexOf(":")
    if (colon > 0 && paper.mounted.includes(block.product.slice(0, colon))) out.push(...(await productBlock(ctx, { ...block, product: block.product.slice(colon + 1) })))
    else out.push(`_${code(block.product)} is in a study that is not attached, so it cannot be shown here._`, "")
  }
  return out
}

const stateBadges = (s: PaperSection) => `${badge(s.written ? "written" : "not written")}${s.changed ? ` ${badge("changed")}` : ""}`

const where = (ctx: Context, paper: PaperModel, s: PaperSection) =>
  s.content === "own"
    ? "Its own text"
    : s.content === "override"
      ? `Its own text, replacing ${s.from ? ref(ctx, paper, s.from) : "a report section"}`
      : `${s.from ? ref(ctx, paper, s.from) : "A report section"}, as it is`

export function paperStatus(paper: PaperModel) {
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
    out.push(own ? demote(await prose(ctx, unalias(paper, own), figures)) : "_This section has no text yet._", "", ...(await ownBlocks(ctx, paper, s)))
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

/** Where the PDF of a paper is served. The query changes with the document, so a browser does not show the one it has kept. */
export const pdfUrl = (ctx: Context, paper: PaperModel, version: string) => `${ctx.url("")}${path(paper)}/paper.pdf?v=${version}`

/** The typeset PDF on the overview: a preview and a download, or why there is none. */
function pdfSection(ctx: Context, paper: PaperModel): string[] {
  const { pdf } = paper
  if (!pdf) return []
  if ("reason" in pdf)
    return [
      "## PDF",
      "",
      note("note", "No PDF yet.", `${esc(pdf.reason).replace(/\n/g, "<br>")}<br>The <a href="${ctx.url(path(paper, "read"))}">full text</a> can be printed or saved as PDF from the browser.`),
      "",
    ]
  const url = pdfUrl(ctx, paper, pdf.version)
  return [
    "## PDF",
    "",
    // One line of HTML each, so the Markdown processor leaves them alone.
    `<p class="pf-pdf-actions not-content"><a href="${url}" download="${paper.slug}.pdf">Download the PDF</a> · <a href="${url}" target="_blank" rel="noopener">Open in a new tab</a> · typeset from snapshot ${esc(paper.snapshot ?? "")}</p>`,
    "",
    `<div class="pf-pdf not-content"><iframe src="${url}#view=FitH&navpanes=0" title="PDF of ${esc(paper.title)}" loading="lazy"></iframe></div>`,
    "",
    ...(pdf.notes.length > 0 ? [note("caution", "Typesetting notes.", pdf.notes.map(esc).join("<br>")), ""] : []),
  ]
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
  out.push(...pdfSection(ctx, paper))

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
    `- [Full text](${ctx.url(path(paper, "read"))}): the whole paper on one page, ready to print or save as PDF`,
    `- [Review comments](${ctx.url(path(paper, "reviews"))}): ${count(paper.reviews.length, "comment")}, ${pending} pending${paper.reviews.some((r) => r.reviewer === "ai") ? `, ${paper.reviews.filter((r) => r.reviewer === "ai").length} from AI reviewers` : ""}`,
    `- [History](${ctx.url(path(paper, "history"))}): ${count(paper.snapshots.length, "snapshot")}${paper.history ? `, ${count(paper.history.revisions.length, "revision")}` : ""}, and the comments and items between them`,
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
  return {
    id: `${path(paper)}/index`,
    title: paper.title,
    label: "Overview",
    description: paper.claim,
    order: 0,
    body: out.join("\n"),
    pdf: paper.pdf && "file" in paper.pdf ? { slug: paper.slug, file: paper.pdf.file } : undefined,
  }
}

/** How many comments came from AI reviewers (a battle test before the real review), and how many of those are still pending. */
function aiNote(paper: PaperModel): string {
  const ai = paper.reviews.filter((r) => r.reviewer === "ai")
  if (ai.length === 0) return ""
  const pending = ai.filter((r) => r.disposition === "pending").length
  return ` ${count(ai.length, "comment")} came from AI reviewers (a battle test with \`paperflow paper ai-review\`), ${pending} of them pending; they are answered like a person's.`
}

// --- Revisions -------------------------------------------------------------------------------------------------------------------------------

/** The items, in any revision, that answer a comment. */
const itemsOf = (paper: PaperModel, comment: string): { revision: PaperRevision; item: PaperRevisionItem }[] =>
  (paper.history?.revisions ?? []).flatMap((revision) => revision.items.filter((i) => i.comments.includes(comment)).map((item) => ({ revision, item })))

const revisionAnchor = (version: string) => `revision-${slug(version)}`

/** A listed change: the object or section, its class, and what lies downstream of it. */
function change(ctx: Context, paper: PaperModel, c: PaperChange): string {
  const then = c.downstream.length > 0 ? ` (then ${c.downstream.map((d) => ref(ctx, paper, d)).join(", ")})` : ""
  return `${ref(ctx, paper, c.ref)} ${badge(c.class ?? "unclassed")}${then}`
}

const itemBadges = (item: PaperRevisionItem) => `${badge(item.status)}${item.visibility === "internal" ? ` ${badge("internal")}` : ""}`

/** The item that answers a comment, linked to its revision on the history page. */
function answeredBy(ctx: Context, paper: PaperModel, r: PaperReview): string {
  const found = itemsOf(paper, r.id)
  if (found.length === 0) return "-"
  return found.map(({ revision, item }) => `[${esc(item.id)} in ${esc(revision.version)}](${ctx.url(path(paper, "history"))}#${revisionAnchor(revision.version)}) ${itemBadges(item)}`).join("<br>")
}

/** What changed for a comment: the changes of its items, or the `changes` an older comment recorded itself. */
function changesOf(ctx: Context, paper: PaperModel, r: PaperReview): string {
  const listed = itemsOf(paper, r.id).flatMap(({ item }) => item.changes)
  if (listed.length > 0) return listed.map((c) => change(ctx, paper, c)).join("<br>")
  return refs(ctx, paper, r.changes)
}

/** The version the revisions settle a comment in; an older comment's own `resolved_in` only when no revision settles it. */
function settledCell(paper: PaperModel, r: PaperReview): string {
  const settled = paper.settled[r.id]
  if (settled) return cell(settled)
  return r.resolved_in ? `${cell(r.resolved_in)} (recorded)` : "-"
}

/** One revision: its items, each with its reason, the comments it answers and what it changed. */
function revisionBlock(ctx: Context, paper: PaperModel, revision: PaperRevision): string[] {
  const out = [`## Revision ${esc(revision.version)}${revision.open ? " (open)" : ""} {#${revisionAnchor(revision.version)}}`, ""]
  out.push(`<p class="pf-status">The work from ${esc(revision.from)} to ${esc(revision.version)}${revision.open ? ", not snapshotted yet" : ""}: ${count(revision.items.length, "item")}.</p>`, "")
  if (revision.items.length === 0) return [...out, "_No items._", ""]
  out.push(
    table(
      ["Item", "State", "Reason", "Answers", "Changes", "Owner"],
      revision.items.map((i) => [
        code(i.id),
        itemBadges(i),
        cell(i.reason),
        i.comments.length > 0 ? i.comments.map(code).join(", ") : "-",
        i.changes.length > 0 ? i.changes.map((c) => change(ctx, paper, c)).join("<br>") : "-",
        cell(i.owner ?? "-"),
      ]),
    ),
    "",
  )
  return out
}

/** The comments on one version. */
function commentsOn(ctx: Context, paper: PaperModel, version: string): string[] {
  const on = paper.reviews.filter((r) => r.on === version)
  if (on.length === 0) return []
  return [
    `Comments on ${esc(version)}:`,
    "",
    table(
      ["Comment", "Reviewer", "Gist", "Disposition", "Item"],
      on.map((r) => [code(r.id), r.reviewer === "ai" ? `${cell(r.label ?? "-")} ${badge("ai")}` : cell(r.label ?? "-"), cell(r.gist), badge(r.disposition), answeredBy(ctx, paper, r)]),
    ),
    "",
  ]
}

/** The paper's history, oldest first: each snapshot, the comments on it, and the revision that answered them, up to the version being worked on. */
function historyPage(ctx: Context, paper: PaperModel, order: number): Page {
  const out: string[] = [
    "How the paper came to be: each snapshot, the comments on it, and the revision that answered them. Every item gives a reason; an `internal` one is the Author's own record and is left out of the export. Each change is classed by `paperflow paper status` against the version its revision starts from: an `added` object did not exist in the study then, so it is work done after the results and the review were known.",
    "",
  ]
  const history = paper.history
  if (!history) {
    out.push(note("note", "No history from this Paperflow.", "The Paperflow CLI in use does not report revisions. Update it to see the work between snapshots."), "")
    if (paper.snapshots.length > 0) out.push(`Snapshots: ${paper.snapshots.map(esc).join(", ")}.`, "")
  } else if (history.snapshots.length === 0 && history.revisions.length === 0) out.push("_No snapshot yet. The history starts with the first one, `paperflow paper snapshot`._")
  else {
    const revisions = new Map(history.revisions.map((r) => [r.version, r]))
    for (const s of history.snapshots) {
      const revision = revisions.get(s.version)
      if (revision) out.push(...revisionBlock(ctx, paper, revision))
      const facts = [s.tag ? `tagged <code>${esc(s.tag)}</code>` : "not tagged in Git", ...(s.based_on ? [`based on ${esc(s.based_on)}`] : [])]
      out.push(`## ${esc(s.version)} {#${slug(s.version)}}`, "", `<p class="pf-status">${badge("snapshot")}${s.dirty ? ` ${badge("dirty")}` : ""} ${facts.join(" · ")}</p>`, "")
      if (s.dirty) out.push(note("caution", "Forced over uncommitted changes.", "No commit holds what this snapshot recorded, so Git cannot bring this version back exactly."), "")
      out.push(...commentsOn(ctx, paper, s.version))
    }
    for (const r of history.revisions.filter((r) => !history.snapshots.some((s) => s.version === r.version))) out.push(...revisionBlock(ctx, paper, r))
  }
  return { id: path(paper, "history"), title: `History of ${paper.title}`, label: "History", order, body: out.join("\n") }
}

function reviewsPage(ctx: Context, paper: PaperModel, order: number): Page {
  const body =
    paper.reviews.length === 0
      ? "_No review comments yet._"
      : table(
          ["Comment", "On", "Reviewer", "Gist", "Concerns", "Disposition", "Response", "Item", "Changes", "Settled in"],
          paper.reviews.map((r) => [
            code(r.id),
            cell(r.on ?? "-"),
            r.reviewer === "ai" ? `${cell(r.label ?? "-")} ${badge("ai")}${r.agent ? ` ${cell(r.model ? `${r.agent} ${r.model}` : r.agent)}` : ""}` : cell(r.label ?? "-"),
            cell(r.gist),
            refs(ctx, paper, r.concerns),
            badge(r.disposition),
            cell(r.response ?? "-"),
            answeredBy(ctx, paper, r),
            changesOf(ctx, paper, r),
            settledCell(paper, r),
          ]),
        )
  return {
    id: path(paper, "reviews"),
    title: `Review comments on ${paper.title}`,
    label: "Reviews",
    order,
    body: `A comment is the paper's own record: what a reviewer raised, what was done and where.${aiNote(paper)}\n\n${body}`,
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

// --- The full text -------------------------------------------------------------------------------------------------------------------------

/** `PS-2.1` is section 2.1, one level below 2. */
const numberOf = (id: string) => id.replace(/^PS-/i, "")
const depthOf = (id: string) => numberOf(id).split(".").length

/** One entry of the list of references, from what the study records about the source (its CSL data and URL). */
function referenceEntry(ctx: Context, id: string, n: number): string {
  const o = ctx.byId.get(id) as Obj<SourceData> | undefined
  const csl = o?.data.csl
  const authors = (csl?.author ?? []).map((a) => [a.family, a.given].filter(Boolean).join(", ")).filter(Boolean)
  const year = csl?.issued?.["date-parts"]?.[0]?.[0]
  const url = o?.data.url
  const parts = [
    authors.length > 0 ? esc(authors.length > 3 ? `${authors.slice(0, 3).join("; ")} et al.` : authors.join("; ")) : "",
    year ? `(${esc(String(year))})` : "",
    csl?.title ? `<em>${esc(csl.title)}</em>` : esc(id),
    csl?.["container-title"] ? esc(csl["container-title"]) : "",
    url ? `<a href="${esc(url)}">${esc(url)}</a>` : "",
    o?.data.accessed ? `Accessed ${esc(o.data.accessed)}` : "",
  ].filter(Boolean)
  const link = o ? ` <a class="pf-ent pf-noprint" data-kind="source" data-id="${esc(id)}" href="${ctx.url(`sources/${slug(id)}`)}">${esc(id)}</a>` : ""
  return `<li id="ref-${slug(id)}" value="${n}">${parts.join(". ")}.${link}</li>`
}

/**
 * The whole paper on one page, as a reader or a reviewer gets it: the sections in the order of the outline with their numbers, the text of each
 * (its own, or the report section it takes, with that section's figures and tables), citations numbered in the order they first appear and the
 * list of references. The page prints as a document (`docs.css`, `@media print`); everything that is about the records rather than the text
 * (states, notes, the table of numbers) is marked `pf-noprint`. It is a reading copy, not the typeset paper: that is made from `paperflow paper export`.
 */
async function readPage(ctx: Context, paper: PaperModel, order: number): Promise<Page> {
  const figures = new Map<string, { ref: string; recorded: string; shown: string }>()
  const cites = new Map<string, number>()
  const { errors } = paperStatus(paper)
  const changed = paper.changedSinceSnapshot.length
  const meta = [
    paper.venue ? esc(paper.venue) : "",
    paper.snapshot ? `Snapshot ${esc(paper.snapshot)}${changed > 0 ? `, ${count(changed, "section")} changed since` : ""}` : "No snapshot yet",
    `Rendered ${esc(ctx.today)}`,
  ].filter(Boolean)
  const out: string[] = [
    // One line of HTML, so the Markdown processor leaves it alone. The print button is wired in public/viewer.js.
    `<div class="pf-paper-head not-content"><p class="pf-paper-meta">${meta.join(" · ")}</p>${paper.claim ? `<p class="pf-paper-claim pf-noprint"><strong>Main claim.</strong> ${esc(paper.claim)}</p>` : ""}<p class="pf-paper-actions pf-noprint"><button type="button" class="pf-print" data-print>Print or save as PDF</button> ${paper.pdf && "file" in paper.pdf ? `<a href="${pdfUrl(ctx, paper, paper.pdf.version)}" download="${paper.slug}.pdf">Download the typeset PDF</a> · ` : ""}<a href="${ctx.url(path(paper))}">Overview</a> · <a href="${ctx.url(path(paper, "reviews"))}">Reviews</a></p></div>`,
    "",
  ]
  if (errors > 0 || changed > 0 || paper.sections.some((s) => !s.written))
    out.push(
      `<div class="pf-noprint">${note(
        "caution",
        "This is a working copy.",
        [
          errors > 0 ? `${count(errors, "error")} in the paper.` : "",
          changed > 0 ? `${paper.changedSinceSnapshot.map(esc).join(", ")} changed since the snapshot.` : "",
          paper.sections.some((s) => !s.written) ? `${count(paper.sections.filter((s) => !s.written).length, "section")} not written yet.` : "",
        ]
          .filter(Boolean)
          .join(" "),
      )}</div>`,
      "",
    )
  for (const s of paper.sections) {
    const depth = depthOf(s.id)
    const level = "#".repeat(Math.min(depth + 1, 6))
    // Only a top-level heading can carry an anchor (src/render/blocks.ts); the anchor is the ID of the section, as on its own page.
    out.push(`${level} ${esc(numberOf(s.id))} ${esc(s.title)}${depth === 1 ? ` {#${slug(s.id)}}` : ""}`, "")
    if (!s.written || s.changed) out.push(`<p class="pf-aside pf-noprint">${stateBadges(s)} <a href="${ctx.url(path(paper, s.id))}">${esc(s.id)}</a></p>`, "")
    let text: string[]
    if (s.content === "report") {
      const colon = s.from?.indexOf(":") ?? -1
      const id = s.from && colon > 0 && paper.mounted.includes(s.from.slice(0, colon)) ? s.from.slice(colon + 1) : undefined
      const section = id ? (ctx.byId.get(id) as Obj<SectionData> | undefined) : undefined
      text = section
        ? [...(section.data.opening ? [`**${(await prose(ctx, section.data.opening, figures, cites)).trim()}**`, ""] : []), ...(await reportBlocks(ctx, section, figures, cites))]
        : [note("caution", "The report section is not available.", `${esc(s.from ?? "No report section")} is not in the attached study, so its text cannot be shown here.`), ""]
    } else {
      const own = paper.text.get(s.anchor ?? s.id.toLowerCase())
      let body = own ? await prose(ctx, unalias(paper, own), figures, cites) : ""
      for (let i = 0; i < depth; i++) body = demote(body)
      text = [own ? body : "_This section has no text yet._", "", ...(await ownBlocks(ctx, paper, s))]
    }
    out.push(...text)
  }
  if (cites.size > 0)
    out.push(
      "## References {#references}",
      "",
      `<ol class="pf-refs">${[...cites.entries()].map(([id, n]) => referenceEntry(ctx, id, n)).join("")}</ol>`,
      "",
      '<p class="pf-aside pf-noprint">From the records of the sources in the study. The typeset paper formats them in the style of its venue.</p>',
      "",
    )
  if (figures.size > 0)
    out.push(
      "## Numbers in this paper {#numbers}",
      "",
      "Each number with the cell it was read from. Not printed.",
      "",
      table(
        ["Cell", "Shown as", "Recorded value", "Trace it"],
        [...figures.values()].sort((a, b) => (a.ref < b.ref ? -1 : 1)).map((f) => [code(f.ref), cell(f.shown), cell(f.recorded), code(`paperflow trace '${f.ref}'`)]),
      ),
      "",
    )
  return { id: path(paper, "read"), title: paper.title, label: "Full text", description: paper.claim, order, body: out.join("\n"), layout: "reading" }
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
    pages.push(paperPage(ctx, paper), await readPage(ctx, paper, 1))
    let order = 2
    for (const s of paper.sections) pages.push(await sectionPage(ctx, paper, s, order++))
    pages.push(reviewsPage(ctx, paper, order++), historyPage(ctx, paper, order++), materialsPage(ctx, paper, order))
  }
  return pages
}
