import { execFile } from "node:child_process"
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"

import { json } from "../study/cli.ts"
import type { PaperIndex, Typeset } from "./paper.ts"

// The steps the typeset command (main.ts) and the site (site.ts) share: read the export index, write the Typst source and compile it.

export type Export = { index: PaperIndex } | { spawnError: string } | { refused: string }

/** The export index of a paper, or why there is none. `paperflow paper export` writes nothing. */
export async function exportIndex(paperDir: string, bin: string): Promise<Export> {
  const { value, result } = await json<PaperIndex & { reasons?: string[] }>({ studyDir: paperDir, bin }, ["paper", "export"])
  if (result.spawnError) return { spawnError: result.spawnError }
  if (result.code !== 0 || !value?.sections) return { refused: value?.reasons?.join("\n") || result.stderr.trim() || result.stdout.trim() }
  return { index: value }
}

/** Writes `paper.typ`, `references.bib` and the figures into `outDir`. */
export function writeTypeset(outDir: string, typeset: Typeset, styleFile?: string): void {
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, "paper.typ"), typeset.typ)
  if (typeset.bib) writeFileSync(join(outDir, "references.bib"), typeset.bib)
  if (styleFile) copyFileSync(styleFile, join(outDir, basename(styleFile)))
  for (const asset of typeset.assets) {
    mkdirSync(dirname(join(outDir, asset.to)), { recursive: true })
    copyFileSync(asset.from, join(outDir, asset.to))
  }
}

/** Compiles `paper.typ` in `outDir` to `paper.pdf`. The code is `ENOENT` when Typst is not installed. */
export function compilePdf(outDir: string, typst: string): Promise<{ code: number | string; stderr: string }> {
  return new Promise((done) =>
    execFile(typst, ["compile", "paper.typ", "paper.pdf"], { cwd: outDir, encoding: "utf8", timeout: 120_000 }, (error, _stdout, stderr) => done({ code: error ? (error.code ?? 1) : 0, stderr })),
  )
}
