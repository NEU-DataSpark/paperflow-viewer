import { existsSync, realpathSync } from "node:fs"
import { readdir, readFile } from "node:fs/promises"
import { join, resolve } from "node:path"

import { parse } from "yaml"

import { failure, json, pool, type CliOptions } from "./cli.ts"
import { splitText } from "./text.ts"
import type { Issue, PaperBlock, PaperModel, PaperProblem, PaperReview, PaperRevision, PaperSection, PaperVersion } from "./types.ts"

// Reads the papers that draw on the mounted study. A paper is a separate root (PAPER.yaml) that never writes to the studies it reads, so it is read like the study: through the Paperflow CLI (`paper status` and `paper validate`, with `--json`)
// and a few plain files (the outline, the scope, the paper's own text, the review comments). It never throws: a broken paper is a problem to show, not a crash.

const slugOf = (text: string) =>
  text
    .replace(/[^a-z0-9_-]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase() || "paper"

/** The roots under `dir`: `dir` itself when it has the marker file, otherwise its sub-folders that have it. */
async function rootsIn(dir: string, marker: string): Promise<string[]> {
  if (existsSync(join(dir, marker))) return [dir]
  let names: string[]
  try {
    names = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name)
  } catch {
    return []
  }
  return names.sort().flatMap((name) => (existsSync(join(dir, name, marker)) ? [join(dir, name)] : []))
}

/** Where roots are looked for: the named folder of the study, then every folder in `extra`. The same root found twice counts once. */
export async function findRoots(root: string, folder: string, marker: string, extra: readonly string[] = []): Promise<string[]> {
  const found = new Set<string>()
  for (const dir of [join(root, folder), ...extra.filter((d) => d.trim() !== "").map((d) => resolve(d))]) for (const hit of await rootsIn(dir, marker)) found.add(hit)
  return [...found]
}

/** Where papers are looked for: `papers/` in the study, then every folder in `extra`. */
export const findPapers = (root: string, extra: readonly string[] = []): Promise<string[]> => findRoots(root, "papers", "PAPER.yaml", extra)

async function yamlFile<T>(dir: string, file: string): Promise<Partial<T> | undefined> {
  try {
    return (parse(await readFile(join(dir, file), "utf8")) ?? undefined) as Partial<T> | undefined
  } catch {
    return undefined
  }
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : [])

/** The blocks of an own text as `outline.yaml` writes them; an entry without a product is left out (`paperflow paper validate` reports it). */
const blocksOf = (value: unknown): PaperBlock[] =>
  (Array.isArray(value) ? value : []).flatMap((b: { product?: unknown; as?: unknown; chart?: unknown } | null) =>
    b && typeof b.product === "string" ? [{ product: b.product, as: typeof b.as === "string" ? b.as : "table", ...(typeof b.chart === "string" ? { chart: b.chart } : {}) }] : [],
  )

/** A path as the file system knows it, so a link or a different spelling of the same folder still matches. */
export function real(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return resolve(path)
  }
}

interface Status {
  paper: string | null
  unaccounted: string[]
  sections: { id: string; title: string; kind: string; content: PaperSection["content"]; written: boolean }[]
  snapshot: string | null
  changedSinceSnapshot: string[] | null
  /** Since Paperflow has revisions; an older CLI prints neither. */
  history?: { snapshots?: unknown; revisions?: unknown }
  settled?: Record<string, unknown>
}

const optText = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined)

/** The history as `paper status` prints it, kept to the fields the pages use. Entries without a version are left out. */
function historyOf(value: Status["history"]): PaperModel["history"] {
  if (!value || typeof value !== "object") return undefined
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : [])
  const snapshots: PaperVersion[] = list(value.snapshots).flatMap((s) =>
    typeof s.version === "string" ? [{ version: s.version, based_on: optText(s.based_on) ?? null, dirty: s.dirty === true, tag: optText(s.tag) ?? null }] : [],
  )
  const revisions: PaperRevision[] = list(value.revisions).flatMap((r) =>
    typeof r.version === "string"
      ? [
          {
            version: r.version,
            from: optText(r.from) ?? "",
            open: r.open === true,
            items: list(r.items).map((i) => ({
              id: optText(i.id) ?? "",
              status: optText(i.status) ?? "planned",
              visibility: optText(i.visibility) ?? "internal",
              ...(typeof i.owner === "string" ? { owner: i.owner } : {}),
              comments: strings(i.comments),
              reason: optText(i.reason) ?? "",
              changes: list(i.changes).map((c) => ({ ref: optText(c.ref) ?? "", class: optText(c.class) ?? null, downstream: strings(c.downstream) })),
            })),
          },
        ]
      : [],
  )
  return { snapshots, revisions }
}

interface OutlineSection {
  id: string
  from?: string
  overrides?: string
  text?: string
  answers?: unknown
  uses?: unknown
  blocks?: unknown
}

/** Reads one paper. */
async function readPaper(options: CliOptions, dir: string, root: string): Promise<PaperModel | PaperProblem> {
  const opts = { ...options, studyDir: dir }
  const [status, validate] = await Promise.all([json<Status>(opts, ["paper", "status"]), json<{ issues: Issue[] }>(opts, ["paper", "validate"])])
  if (!status.value?.sections) return { dir, message: failure(status.result, "paper status") }
  const config = await yamlFile<{ name: string; title: string; language: string; venue: string; studies: Record<string, string> }>(dir, "PAPER.yaml")
  if (!config) return { dir, message: "PAPER.yaml cannot be read." }
  const [scope, materials, outline] = await Promise.all([
    yamlFile<{ main_claim: string; selected: { ref: string; role: string }[]; excluded: { ref: string; reason: string }[] }>(dir, "scope.yaml"),
    yamlFile<{ items: { ref: string; role: string; note?: string }[] }>(dir, "materials.yaml"),
    yamlFile<{ sections: OutlineSection[] }>(dir, "outline.yaml"),
  ])
  const text = new Map<string, string>()
  try {
    for (const [anchor, body] of splitText(await readFile(join(dir, "text.md"), "utf8"))) text.set(anchor, body)
  } catch {
    // No text yet.
  }

  const reviews: PaperReview[] = []
  try {
    for (const file of (await readdir(join(dir, "reviews"))).filter((f) => /\.ya?ml$/.test(f)).sort()) {
      const r = await yamlFile<PaperReview>(join(dir, "reviews"), file)
      if (r?.id)
        reviews.push({
          id: String(r.id),
          on: r.on,
          label: r.label,
          reviewer: r.reviewer === "ai" ? "ai" : "human",
          agent: r.agent === undefined ? undefined : String(r.agent),
          model: r.model === undefined ? undefined : String(r.model),
          gist: String(r.gist ?? ""),
          concerns: strings(r.concerns),
          disposition: String(r.disposition ?? "pending"),
          response: r.response,
          changes: strings(r.changes),
          resolved_in: r.resolved_in,
        })
    }
  } catch {
    // No review comments yet.
  }
  let snapshots: string[] = []
  try {
    snapshots = (await readdir(join(dir, "snapshots"))).filter((f) => /\.ya?ml$/.test(f)).map((f) => f.replace(/\.ya?ml$/, ""))
    snapshots.sort((a, b) => Number(a.replace(/\D/g, "")) - Number(b.replace(/\D/g, "")) || (a < b ? -1 : 1))
  } catch {
    // No snapshot yet.
  }

  const studies = Object.fromEntries(Object.entries(config.studies ?? {}).map(([alias, path]) => [alias, String(path)]))
  const mounted = Object.entries(studies)
    .filter(([, path]) => real(resolve(dir, path)) === real(root))
    .map(([alias]) => alias)
    .sort()
  const changed = new Set(status.value.changedSinceSnapshot ?? [])
  const outlined = new Map((outline?.sections ?? []).map((s) => [s.id, s]))
  const name = String(config.name ?? status.value.paper ?? "paper")
  return {
    dir,
    slug: slugOf(name),
    name,
    title: String(config.title ?? name),
    venue: config.venue ? String(config.venue) : undefined,
    language: config.language ? String(config.language) : undefined,
    studies,
    mounted,
    claim: scope?.main_claim ? String(scope.main_claim) : undefined,
    selected: (scope?.selected ?? []).map((s) => ({ ref: String(s.ref), role: String(s.role) })),
    excluded: (scope?.excluded ?? []).map((e) => ({ ref: String(e.ref), reason: e.reason ? String(e.reason) : undefined })),
    unaccounted: status.value.unaccounted ?? [],
    materials: (materials?.items ?? []).map((m) => ({ ref: String(m.ref), role: String(m.role), note: m.note ? String(m.note) : undefined })),
    sections: status.value.sections.map((s) => {
      const o = outlined.get(s.id)
      return {
        ...s,
        from: o?.from ?? o?.overrides,
        anchor: s.content === "report" ? undefined : (o?.text?.split("#")[1] ?? s.id).toLowerCase(),
        answers: strings(o?.answers),
        uses: strings(o?.uses),
        blocks: s.content === "report" ? [] : blocksOf(o?.blocks),
        changed: changed.has(s.id),
      }
    }),
    text,
    reviews,
    snapshots,
    snapshot: status.value.snapshot ?? null,
    changedSinceSnapshot: [...changed].sort(),
    history: historyOf(status.value.history),
    settled: Object.fromEntries(Object.entries(status.value.settled ?? {}).flatMap(([id, v]) => (typeof v === "string" ? [[id, v]] : []))),
    issues: validate.value?.issues ?? [{ code: "VIEWER", severity: "error", message: failure(validate.result, "paper validate") }],
  }
}

/** Reads every paper that can be found for the study at `root`. Two papers with the same name get `-2`, `-3` in the order of their folders, so the pages keep their addresses. */
export async function loadPapers(options: CliOptions, root: string, extra: readonly string[] = []): Promise<{ papers: PaperModel[]; problems: PaperProblem[] }> {
  const read = await pool(await findPapers(root, extra), 4, (dir) => readPaper(options, dir, root))
  const papers = read.filter((r): r is PaperModel => "slug" in r)
  const used = new Set<string>()
  for (const paper of papers) {
    let candidate = paper.slug
    for (let n = 2; used.has(candidate); n++) candidate = `${paper.slug}-${n}`
    used.add(candidate)
    paper.slug = candidate
  }
  return { papers, problems: read.filter((r): r is PaperProblem => !("slug" in r)) }
}
