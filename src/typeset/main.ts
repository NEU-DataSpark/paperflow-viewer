import { execFile } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { parseArgs } from "node:util"

import { json } from "../study/cli.ts"
import { typesetPaper, type PaperIndex } from "./paper.ts"

// The typesetting command: node src/typeset/main.ts <paper-dir> --out <dir>
// Reads the export index (from `paperflow paper export`, or --index), writes paper.typ, references.bib, the figures and notes.md into --out,
// and compiles paper.pdf with Typst when it is installed. It writes nothing into the paper or the study.

const USAGE = `Usage: node src/typeset/main.ts <paper-dir> --out <dir> [options]

Typesets a Paperflow paper with Typst from its export index. The paper must pass \`paperflow paper export\`:
no errors, nothing pending, and exactly its latest snapshot.

Options:
  --out <dir>        Where paper.typ, references.bib, figures/, notes.md and paper.pdf go (required)
  --index <file>     Read this export index instead of running paperflow paper export
  --style <style>    Citation style: a Typst built-in (ieee, apa, chicago-author-date, ...) or a .csl file (default ieee)
  --author <name>    An author for the title block; repeat for more
  --max-rows <n>     Rows a data table shows before it is cut (default 40)
  --no-appendix      Leave out the appendix of verdicts, data tables, datasets and rules
  --no-pdf           Write the Typst source only
  -h, --help         Show this help

Environment: PAPERFLOW_BIN (the Paperflow CLI, default paperflow), TYPST_BIN (default typst).`

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      out: { type: "string" },
      index: { type: "string" },
      style: { type: "string" },
      author: { type: "string", multiple: true },
      "max-rows": { type: "string" },
      "no-appendix": { type: "boolean" },
      "no-pdf": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  })
  if (values.help) {
    process.stdout.write(`${USAGE}\n`)
    return 0
  }
  const [paperArg] = positionals
  if (!paperArg || !values.out) {
    process.stderr.write(`${USAGE}\n`)
    return 2
  }
  const paperDir = resolve(paperArg)
  const outDir = resolve(values.out)
  if (!existsSync(join(paperDir, "PAPER.yaml"))) {
    process.stderr.write(`typeset: ${paperDir} has no PAPER.yaml\n`)
    return 2
  }

  let index: PaperIndex | undefined
  if (values.index) index = JSON.parse(readFileSync(resolve(values.index), "utf8")) as PaperIndex
  else {
    const { value, result } = await json<PaperIndex>({ studyDir: paperDir, bin: process.env.PAPERFLOW_BIN || "paperflow" }, ["paper", "export"])
    if (result.spawnError) {
      process.stderr.write(`typeset: could not run the Paperflow CLI (${result.spawnError}). Install it or set PAPERFLOW_BIN.\n`)
      return 3
    }
    if (result.code !== 0 || !value?.sections) {
      process.stderr.write(`typeset: paperflow paper export refused the paper:\n${result.stderr.trim() || result.stdout.trim()}\n`)
      return 1
    }
    index = value
  }

  let style = values.style
  const styleFile = style?.endsWith(".csl") ? resolve(style) : undefined
  if (styleFile) style = basename(styleFile)
  const maxRows = values["max-rows"] ? Number(values["max-rows"]) : undefined
  const typeset = typesetPaper(paperDir, index, { style, authors: values.author, maxRows, noAppendix: values["no-appendix"] })

  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, "paper.typ"), typeset.typ)
  if (typeset.bib) writeFileSync(join(outDir, "references.bib"), typeset.bib)
  if (styleFile) copyFileSync(styleFile, join(outDir, basename(styleFile)))
  for (const asset of typeset.assets) {
    mkdirSync(dirname(join(outDir, asset.to)), { recursive: true })
    copyFileSync(asset.from, join(outDir, asset.to))
  }
  const notes = typeset.notes.length > 0 ? typeset.notes.map((n) => `- ${n}`).join("\n") : "Nothing to note."
  writeFileSync(join(outDir, "notes.md"), `# Notes on typesetting ${index.paper.name} (snapshot ${index.paper.snapshot})\n\n${notes}\n`)
  process.stdout.write(`wrote ${join(outDir, "paper.typ")}${typeset.bib ? " and references.bib" : ""}${typeset.assets.length ? `, ${typeset.assets.length} figure(s)` : ""}\n`)
  for (const n of typeset.notes) process.stdout.write(`note: ${n}\n`)

  if (values["no-pdf"]) return 0
  const typst = process.env.TYPST_BIN || "typst"
  const compiled = await new Promise<{ code: number | string; stderr: string }>((done) =>
    execFile(typst, ["compile", "paper.typ", "paper.pdf"], { cwd: outDir, encoding: "utf8" }, (error, _stdout, stderr) => done({ code: error ? (error.code ?? 1) : 0, stderr })),
  )
  if (compiled.code === "ENOENT") {
    process.stdout.write(`typst is not installed (or set TYPST_BIN); compile it with: typst compile ${join(outDir, "paper.typ")}\n`)
    return 0
  }
  if (compiled.code !== 0) {
    process.stderr.write(`typeset: typst could not compile paper.typ:\n${compiled.stderr.trim()}\n`)
    return 1
  }
  if (compiled.stderr.trim()) process.stderr.write(`${compiled.stderr.trim()}\n`)
  process.stdout.write(`wrote ${join(outDir, "paper.pdf")}\n`)
  return 0
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error: unknown) => {
    process.stderr.write(`typeset: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exit(1)
  },
)
