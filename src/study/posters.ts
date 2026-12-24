import { resolve } from "node:path"
import { readFile } from "node:fs/promises"

import { parse } from "yaml"

import { failure, json, pool, type CliOptions } from "./cli.ts"
import { findRoots, real } from "./papers.ts"
import type { Issue, PosterModel, PosterProblem, PosterStatus } from "./types.ts"

// Reads the posters that draw on the mounted study. A poster is a separate root (POSTER.yaml) that never writes to the studies it reads.
// Everything about it comes from `paperflow poster status` (which carries the whole layout, so a poster without a snapshot can be drawn) and `poster validate`;
// the text, images and study files the layout names are read when the sheet is drawn. It never throws: a broken poster is a problem to show.

const slugOf = (text: string) =>
  text
    .replace(/[^a-z0-9_-]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase() || "poster"

/** The studies a poster names, each as its alias and its folder. */
async function studiesOf(dir: string): Promise<[string, string][]> {
  let studies: Record<string, unknown> = {}
  try {
    studies = (parse(await readFile(resolve(dir, "POSTER.yaml"), "utf8")) as { studies?: Record<string, unknown> } | null)?.studies ?? {}
  } catch {
    // `poster validate` says what is wrong with the file.
  }
  return Object.entries(studies).map(([alias, path]) => [alias, resolve(dir, String(path))])
}

async function readPoster(options: CliOptions, dir: string, root: string): Promise<PosterModel | PosterProblem> {
  const opts = { ...options, studyDir: dir }
  const [status, validate] = await Promise.all([json<PosterStatus>(opts, ["poster", "status"]), json<{ issues: Issue[] }>(opts, ["poster", "validate"])])
  if (!status.value?.panels) return { dir, message: failure(status.result, "poster status") }
  const issues = validate.value?.issues ?? [{ code: "VIEWER", severity: "error" as const, id: "", file: "", message: failure(validate.result, "poster validate") }]
  if (!status.value.poster) return { dir, message: issues.map((i) => `${i.code} ${i.file}: ${i.message}`).join("\n") || "POSTER.yaml or panels.yaml cannot be read." }
  const studies = await studiesOf(dir)
  const mounted = studies
    .filter(([, path]) => real(path) === real(root))
    .map(([alias]) => alias)
    .sort()
  return { dir, slug: slugOf(status.value.poster.name), status: { ...status.value, poster: status.value.poster }, issues, roots: [dir, ...studies.map(([, path]) => path)], mounted }
}

/** Reads every poster in `posters/` of the study and in the folders of `extra`. Two posters with the same name get `-2`, `-3` in the order of their folders. */
export async function loadPosters(options: CliOptions, root: string, extra: readonly string[] = []): Promise<{ posters: PosterModel[]; problems: PosterProblem[] }> {
  const read = await pool(await findRoots(root, "posters", "POSTER.yaml", extra), 4, (dir) => readPoster(options, dir, root))
  const posters = read.filter((r): r is PosterModel => "slug" in r)
  const used = new Set<string>()
  for (const poster of posters) {
    let candidate = poster.slug
    for (let n = 2; used.has(candidate); n++) candidate = `${poster.slug}-${n}`
    used.add(candidate)
    poster.slug = candidate
  }
  return { posters, problems: read.filter((r): r is PosterProblem => !("slug" in r)) }
}
