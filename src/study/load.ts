import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { join, posix, resolve, sep } from "node:path"

import { parse } from "yaml"

import { json, failure, pool, type CliOptions } from "./cli.ts"
import { loadPapers } from "./papers.ts"
import { loadPosters } from "./posters.ts"
import { splitText } from "./text.ts"

export { splitText }

import type { Issue, Kind, Obj, Schedule, SectionData, StudyInfo, StudyModel, StudyState } from "./types.ts"

// Reads a Paperflow study through the Paperflow CLI (`--json`) and a few plain files. The viewer never interprets a verdict or computes a number: it shows what the study records.

export interface LoadOptions extends CliOptions {
  /** Folders with papers besides `papers/` in the study: each is a paper root (has PAPER.yaml) or holds paper roots. */
  paperDirs?: string[]
  /** Folders with posters besides `posters/` in the study: each is a poster root (has POSTER.yaml) or holds poster roots. */
  posterDirs?: string[]
}

/** A path inside the study, or undefined when it would leave the study. */
export function insideStudy(root: string, relative: string): string | undefined {
  const full = resolve(root, relative)
  return full === root || full.startsWith(root + sep) ? full : undefined
}

/** Reads the study mounted at `studyDir`. It never throws: a missing or broken study is a state the site can show and recover from. */
export async function loadStudy(options: LoadOptions): Promise<StudyState> {
  const root = resolve(options.studyDir)
  const opts = { ...options, studyDir: root }
  const manifest = join(root, "STUDY.yaml")
  if (!existsSync(manifest)) return { state: "empty", message: `No STUDY.yaml in ${root}. Attach a Paperflow study there; this page updates as soon as it appears.` }

  let info: StudyInfo
  try {
    const raw = parse(await readFile(manifest, "utf8")) as Partial<StudyInfo> | null
    info = { name: String(raw?.name ?? "study"), title: String(raw?.title ?? raw?.name ?? "Study"), purpose: raw?.purpose ? String(raw.purpose) : undefined, language: raw?.language }
  } catch (error) {
    return { state: "error", message: `STUDY.yaml cannot be read: ${(error as Error).message}` }
  }

  const [validate, status, verify, list, schedule] = await Promise.all([
    json<{ issues: Issue[] }>(opts, ["validate", "--no-registry"]),
    json<{ stale: { id: string; reason: string }[]; stages: StudyModel["stages"] }>(opts, ["status"]),
    json<StudyModel["verify"]>(opts, ["verify"]),
    json<{ objects: { id: string; kind: Kind; file: string }[] }>(opts, ["ls"]),
    json<Schedule>(opts, ["schedule"]),
  ])
  if (!list.value) return { state: "error", message: failure(list.result, "ls"), issues: validate.value?.issues }

  const objects = await pool(list.value.objects, 8, async (entry): Promise<Obj | undefined> => {
    const got = await json<Obj>(opts, ["get", entry.id])
    return got.value ? { id: entry.id, kind: entry.kind, file: entry.file, data: got.value.data } : undefined
  })

  const model: StudyModel = {
    root,
    info,
    objects: objects.filter((o): o is Obj => o !== undefined),
    issues: validate.value?.issues ?? [],
    stale: status.value?.stale ?? [],
    stages: status.value?.stages ?? { next: "hypothesis", hypotheses: [] },
    verify: verify.value ?? { ok: false, checked: 0, issues: [] },
    report: { text: new Map() },
    papers: [],
    paperProblems: [],
    posters: [],
    posterProblems: [],
  }
  if (!validate.value) model.issues.push({ code: "VIEWER", severity: "error", message: failure(validate.result, "validate") })
  // The schedule and the team. A CLI without the `schedule` command (or one that fails) leaves them out: the study still shows, and the pages say why.
  if (Array.isArray(schedule.value?.rows)) model.schedule = schedule.value
  else model.scheduleProblem = schedule.value ? "`paperflow schedule` printed no schedule." : failure(schedule.result, "schedule")

  // The report text: every `{text: "text.md#r-1"}` block names a file under presentation/ and a heading in it.
  try {
    const report = parse(await readFile(join(root, "presentation", "report.yaml"), "utf8")) as { title?: string } | null
    model.report.title = report?.title
  } catch {
    // No report yet.
  }
  const files = new Map<string, Map<string, string>>()
  for (const section of model.objects.filter((o) => o.kind === "section")) {
    for (const block of (section.data as unknown as SectionData).blocks ?? []) {
      if (!block.text) continue
      const [file = "", heading = ""] = block.text.split("#")
      if (!files.has(file)) {
        const full = insideStudy(root, posix.join("presentation", file))
        files.set(file, splitText(full && existsSync(full) ? await readFile(full, "utf8") : ""))
      }
      model.report.text.set(block.text, files.get(file)?.get(heading.toLowerCase()) ?? "")
    }
  }

  // The papers that draw on this study. A paper that cannot be read is listed as a problem; it does not stop the study from showing.
  const { papers, problems } = await loadPapers(opts, root, options.paperDirs)
  model.papers = papers
  model.paperProblems = problems
  // The posters, likewise: an older CLI without `poster` lists each as a problem with the reason.
  const posters = await loadPosters(opts, root, options.posterDirs)
  model.posters = posters.posters
  model.posterProblems = posters.problems
  return { state: "ok", model }
}
