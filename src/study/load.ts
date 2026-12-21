import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { join, posix, resolve, sep } from "node:path"

import { parse } from "yaml"

import type { Issue, Kind, Obj, SectionData, StudyInfo, StudyModel, StudyState } from "./types.ts"

// Reads a Paperflow study through the Paperflow CLI (`--json`) and a few plain files. The viewer never interprets a verdict or computes a number: it shows what the study records.

export interface LoadOptions {
  /** Root of the study (has STUDY.yaml). */
  studyDir: string
  /** The Paperflow CLI. A `.mjs` or `.js` file is run with Node. */
  bin: string
}

interface CliResult {
  code: number
  stdout: string
  stderr: string
  /** Set when the command could not be started. */
  spawnError?: string
}

function runCli(options: LoadOptions, args: string[]): Promise<CliResult> {
  const script = /\.(mjs|cjs|js)$/.test(options.bin)
  const file = script ? process.execPath : options.bin
  const argv = script ? [options.bin, ...args] : args
  return new Promise((done) => {
    execFile(file, argv, { cwd: options.studyDir, maxBuffer: 64 * 1024 * 1024, encoding: "utf8" }, (error, stdout, stderr) => {
      if (error && typeof error.code === "string") return done({ code: 3, stdout: "", stderr, spawnError: `${error.code}: ${error.message}` })
      done({ code: typeof error?.code === "number" ? error.code : 0, stdout, stderr })
    })
  })
}

/** Runs a command that prints JSON. A non-zero exit still carries JSON when the study has errors, so the exit code is reported, not thrown. */
async function json<T>(options: LoadOptions, args: string[]): Promise<{ value?: T; result: CliResult }> {
  const result = await runCli(options, [...args, options.studyDir, "--json"].filter(Boolean))
  try {
    return { value: JSON.parse(result.stdout) as T, result }
  } catch {
    return { result }
  }
}

function failure(result: CliResult, what: string): string {
  if (result.spawnError) return `Could not run the Paperflow CLI (${result.spawnError}). Install it or set PAPERFLOW_BIN.`
  const detail = (result.stderr || result.stdout).trim().split("\n").slice(0, 6).join("\n")
  return `\`paperflow ${what}\` failed (exit ${result.code})${detail ? `:\n${detail}` : "."}`
}

/** Runs `task` over `items` with at most `limit` running at once, keeping the order of the results. */
async function pool<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = []
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++
        results[index] = await task(items[index]!)
      }
    }),
  )
  return results
}

/** A path inside the study, or undefined when it would leave the study. */
export function insideStudy(root: string, relative: string): string | undefined {
  const full = resolve(root, relative)
  return full === root || full.startsWith(root + sep) ? full : undefined
}

/** Splits the report text into the bodies of its `## id` headings, keyed by the lower-case id. */
export function splitText(markdown: string): Map<string, string> {
  const parts = new Map<string, string>()
  let id: string | undefined
  let lines: string[] = []
  const flush = () => {
    if (id !== undefined) parts.set(id, lines.join("\n").trim())
  }
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^##\s+(\S+)\s*$/.exec(line)
    if (heading) {
      flush()
      id = heading[1]!.toLowerCase()
      lines = []
    } else lines.push(line)
  }
  flush()
  return parts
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

  const [validate, status, verify, list] = await Promise.all([
    json<{ issues: Issue[] }>(opts, ["validate", "--no-registry"]),
    json<{ stale: { id: string; reason: string }[]; stages: StudyModel["stages"] }>(opts, ["status"]),
    json<StudyModel["verify"]>(opts, ["verify"]),
    json<{ objects: { id: string; kind: Kind; file: string }[] }>(opts, ["ls"]),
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
  }
  if (!validate.value) model.issues.push({ code: "VIEWER", severity: "error", message: failure(validate.result, "validate") })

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
  return { state: "ok", model }
}
