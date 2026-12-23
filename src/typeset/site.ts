import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { pool } from "../study/cli.ts"
import type { PaperModel, PaperPdf } from "../study/types.ts"
import { compilePdf, exportIndex, writeTypeset } from "./build.ts"
import { typesetPaper } from "./paper.ts"

// The PDF the site offers for each paper: the same document as `typeset` makes, with its defaults, written to a temporary folder outside the study and the paper.

type Made = Extract<PaperPdf, { file: string }>

/** The last PDF of each paper, by its folder. A paper whose document did not change is not compiled again. */
const made = new Map<string, Made & { dir: string }>()
let root: string | undefined

async function typesetOne(paper: PaperModel, bin: string, typst: string): Promise<PaperPdf> {
  const exported = await exportIndex(paper.dir, bin)
  if ("spawnError" in exported) return { reason: `The Paperflow CLI could not be run (${exported.spawnError}).` }
  if ("refused" in exported) return { reason: exported.refused || "paperflow paper export refused the paper." }

  const typeset = typesetPaper(paper.dir, exported.index)
  const hash = createHash("sha256").update(typeset.typ).update("\0").update(typeset.bib)
  for (const asset of typeset.assets) hash.update("\0").update(asset.to).update(readFileSync(asset.from))
  const version = hash.digest("hex").slice(0, 16)
  const last = made.get(paper.dir)
  if (last?.version === version && existsSync(last.file)) return last

  root ??= mkdtempSync(join(tmpdir(), "paperflow-viewer-pdf-"))
  const dir = mkdtempSync(join(root, `${paper.slug}-`))
  writeTypeset(dir, typeset)
  const compiled = await compilePdf(dir, typst)
  if (compiled.code !== 0) {
    rmSync(dir, { recursive: true, force: true })
    if (compiled.code === "ENOENT") return { reason: "Typst is not installed. Install it or set TYPST_BIN." }
    return { reason: `Typst could not compile the paper:\n${compiled.stderr.trim().split("\n").slice(0, 8).join("\n")}` }
  }
  if (last) rmSync(last.dir, { recursive: true, force: true })
  const pdf = { dir, file: join(dir, "paper.pdf"), version, notes: typeset.notes }
  made.set(paper.dir, pdf)
  return pdf
}

/** Sets `pdf` on every paper. It never throws: a paper without a PDF says why. */
export async function typesetPapers(papers: PaperModel[], bin: string, typst: string): Promise<void> {
  await pool(papers, 2, async (paper) => {
    try {
      paper.pdf = await typesetOne(paper, bin, typst)
    } catch (error) {
      paper.pdf = { reason: `The paper could not be typeset: ${(error as Error).message}` }
    }
  })
}
