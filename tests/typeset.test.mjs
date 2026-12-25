import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

import { blocks, escapeText, inline } from "../src/typeset/markdown.ts"
import { bibtex, typesetPaper } from "../src/typeset/paper.ts"

const markers = { cell: (ref) => `<${ref}>`, cite: (ref) => `#cite(label("${ref}"))` }

test("escapeText makes every character Typst reads as markup literal", () => {
  assert.equal(escapeText("#set $x$ *a* _b_ @c <d> [e] `f` ~ = - + / \\"), "\\#set \\$x\\$ \\*a\\* \\_b\\_ \\@c \\<d\\> \\[e\\] \\`f\\` \\~ \\= \\- \\+ \\/ \\\\")
  assert.equal(escapeText("plain, text: 50% & more"), "plain, text: 50% & more")
})

test("inline keeps strong, emphasis, code and links, and resolves markers", () => {
  assert.equal(inline("**bold** and *it* and _it_", markers), "#strong[bold] and #emph[it] and #emph[it]")
  assert.equal(inline("run `a*b` now", markers), "run `a*b` now")
  assert.equal(inline("see [the site](https://x.org/a_b)", markers), 'see #link("https://x.org/a_b")[the site]')
  assert.equal(inline("n = {{cell:P-001#k@n}} ({{cite:s:S-001}}), {{literal: 95% #1}}", markers), 'n \\= \\<P\\-001\\#k\\@n\\> (#cite(label("s:S-001"))), 95% \\#1')
  assert.equal(inline("a snake_case_name stays", markers), "a snake\\_case\\_name stays")
  assert.equal(inline("2 * 3 and a lone *star", markers), "2 \\* 3 and a lone \\*star")
  assert.equal(inline("\\*not emphasis\\*", markers), "\\*not emphasis\\*")
})

test("inline resolves a cell whose row key has spaces, as Paperflow reads it", () => {
  const notes = []
  assert.equal(inline("{{cell:s:P-001#chunked b16|2.0@wer}}", markers, notes), escapeText("<s:P-001#chunked b16|2.0@wer>"))
  assert.equal(inline("{{cell:P-006#D-013 d0143|2.0|4@prep_saved}}", markers, notes), escapeText("<P-006#D-013 d0143|2.0|4@prep_saved>"))
  assert.deepEqual(notes, [])
})

test("a pipe table keeps a marker with a `|` in its row key in one cell", () => {
  const notes = []
  const typ = blocks("| A | B |\n|---|---|\n| {{cell:P-001#a b|2.0@n}} | x |", markers, notes)
  assert.ok(typ.includes(`[${escapeText("<P-001#a b|2.0@n>")}], [x]`), typ)
  assert.deepEqual(notes, [])
})

test("inline notes a marker it cannot read and prints it as written", () => {
  const notes = []
  assert.equal(inline("n is {{cell:P-001@n}} here", markers, notes), escapeText("n is {{cell:P-001@n}} here"))
  inline("{{cite:S 001}} and {{cell:P-001#k@n}", markers, notes)
  assert.equal(notes.length, 3)
  assert.match(notes[0], /\{\{cell:P-001@n\}\}/)
  // A marker shown as code is meant to be read as text.
  const quiet = []
  inline("write `{{cell:P-001@n}}` like this", markers, quiet)
  assert.deepEqual(quiet, [])
})

test("inline reports text it cannot typeset as written", () => {
  const notes = []
  assert.equal(inline("costs $5 ![a plot](plot.png)", markers, notes), "costs \\$5 a plot")
  assert.equal(notes.length, 2)
})

test("blocks turns headings, lists, quotes, code and tables into Typst", () => {
  const typ = blocks(
    [
      "### Method",
      "",
      "First line",
      "second line.",
      "",
      "- one",
      "  - nested",
      "- two",
      "",
      "1. first",
      "2. second",
      "",
      "> quoted",
      "",
      "```py",
      "x = 1 # *",
      "```",
      "",
      "| A | B |",
      "|---|---|",
      "| 1 | *x* |",
    ].join("\n"),
    markers,
    [],
    { headingBase: 2 },
  )
  assert.match(typ, /#heading\(level: 2, numbering: none, outlined: false\)\[Method\]/)
  assert.match(typ, /^First line second line\.$/m)
  assert.match(typ, /^- one\n {2}- nested\n- two$/m)
  assert.match(typ, /^\+ first\n\+ second$/m)
  assert.match(typ, /#quote\(block: true\)\[\nquoted\n\]/)
  assert.match(typ, /```py\nx = 1 # \*\n```/)
  assert.match(typ, /table\.header\(\[A\], \[B\]\)/)
  assert.match(typ, /\[1\], \[#emph\[x\]\]/)
})

test("bibtex maps the CSL of a source to an entry keyed by alias:ID", () => {
  const entry = bibtex("s:S-002", {
    csl: {
      type: "article-journal",
      title: "On {sums}",
      "container-title": "J. Arith.",
      author: [{ family: "Doe", given: "Jane" }, { literal: "The Group" }],
      issued: { "date-parts": [[2024, 3]] },
      DOI: "10.1/x",
    },
  })
  assert.match(entry, /^@article\{s:S-002,/)
  assert.match(entry, /author = \{Doe, Jane and \{The Group\}\},/)
  assert.match(entry, /title = \{On sums\},/)
  assert.match(entry, /journaltitle = \{J\. Arith\.\},/)
  assert.match(entry, /date = \{2024-03\},/)
  assert.match(entry, /doi = \{10\.1\/x\},/)
})

/** A study with a report section and two products (one with a drawn chart), and a paper with its own sections and one that takes the report section. */
function paperFixture() {
  const root = mkdtempSync(join(tmpdir(), "viewer-typeset-"))
  const study = join(root, "study")
  const paper = join(study, "papers", "demo")
  for (const dir of ["presentation", "products/P-001", "products/P-002", "sources/S-001", "sources/S-002", "hypotheses"]) mkdirSync(join(study, dir), { recursive: true })
  mkdirSync(paper, { recursive: true })
  writeFileSync(
    join(study, "presentation", "report.yaml"),
    [
      "sections:",
      "  - id: R-1",
      "    title: Results",
      '    opening: "No counterexample in {{cell:P-001#integer@n}} triples."',
      "    blocks:",
      '      - {text: "text.md#r-1"}',
      "      - {product: P-001, as: chart, chart: rate}",
      "      - {product: P-002, as: chart}",
      "      - {product: P-002, as: table}",
    ].join("\n"),
  )
  writeFileSync(join(study, "presentation", "text.md"), "## r-1\n\nThe rate is {{cell:P-001#integer@rate}} ({{cite:S-001}}).\n")
  writeFileSync(
    join(study, "products", "P-001", "product.json"),
    JSON.stringify({
      id: "P-001",
      title: "Rates",
      key: ["domain"],
      columns: [{ name: "domain" }, { name: "n", type: "int", unit: "triples" }, { name: "rate", type: "float", format: "0.0%" }],
      outputs: [
        { role: "data", path: "data.csv" },
        { role: "chart", path: "other.svg" },
        { role: "chart", path: "rate.png" },
      ],
      charts: [
        { id: "other", title: "Other" },
        { id: "rate", title: "Rate by domain", alt: "One bar per domain" },
      ],
    }),
  )
  writeFileSync(join(study, "products", "P-001", "data.csv"), "domain,n,rate\ninteger,2000,0.315\n")
  writeFileSync(join(study, "products", "P-001", "rate.png"), Buffer.from("89504e470d0a1a0a", "hex"))
  writeFileSync(join(study, "products", "P-001", "other.svg"), "<svg/>")
  writeFileSync(
    join(study, "products", "P-002", "product.json"),
    JSON.stringify({
      id: "P-002",
      title: "Sizes",
      key: ["domain"],
      columns: [
        { name: "domain", label: "Domain" },
        { name: "max", type: "float" },
      ],
      outputs: [{ role: "data", path: "data.csv" }],
      charts: [{ id: "c" }],
    }),
  )
  writeFileSync(join(study, "products", "P-002", "data.csv"), "domain,max\nfloat64,4.5e-13\n")
  writeFileSync(join(study, "sources", "S-001", "source.yaml"), "csl:\n  type: webpage\n  title: Associative property\nurl: https://example.org/a\naccessed: 2026-12-20\n")
  writeFileSync(join(study, "sources", "S-002", "source.yaml"), "csl:\n  title: Unused\n")
  writeFileSync(join(study, "hypotheses", "H-001.yaml"), "title: Addition is associative\n")
  writeFileSync(join(paper, "PAPER.yaml"), "name: demo\ntitle: A demo paper\nschema_version: '1.0'\nstudies:\n  s: ../..\n")
  writeFileSync(
    join(paper, "text.md"),
    "## ps-1\n\nWe ask whether it holds ({{cite:s:S-001}}).\n\n## ps-10\n\nA missing value: {{cell:s:P-001#nope@n}}.\n\n## ps-2-1\n\n### Detail\n\nA subsection.\n\n## ps-3\n\nWe sum it up.\n",
  )
  const product = (id) => ({ ref: `s:${id}`, record: `../../products/${id}/product.json`, files: [] })
  const index = {
    paper: { name: "demo", title: "A demo paper", language: "en", venue: "Nowhere", snapshot: "v2" },
    sections: [
      {
        id: "PS-1",
        title: "Introduction",
        kind: "introduction",
        answers: [],
        content: { type: "own", file: "text.md", anchor: "ps-1" },
        products: [],
        sources: [{ ref: "s:S-001", record: "../../sources/S-001/source.yaml" }],
      },
      {
        id: "PS-10",
        title: "Tenth",
        kind: "other",
        answers: [],
        content: { type: "own", file: "text.md", anchor: "ps-10" },
        products: [product("P-001")],
        sources: [{ ref: "s:S-002", record: "../../sources/S-002/source.yaml" }],
      },
      {
        id: "PS-2",
        title: "Results",
        kind: "results",
        answers: ["s:H-001"],
        content: { type: "report", ref: "s:R-1", record: "../../presentation/report.yaml", texts: [{ file: "../../presentation/text.md", anchor: "r-1" }] },
        products: [product("P-001"), product("P-002")],
        sources: [{ ref: "s:S-001", record: "../../sources/S-001/source.yaml" }],
      },
      { id: "PS-2.1", title: "Sub", kind: "other", answers: [], content: { type: "own", file: "text.md", anchor: "ps-2-1" }, products: [], sources: [] },
      { id: "PS-3", title: "Abstract", kind: "abstract", answers: [], content: { type: "own", file: "text.md", anchor: "ps-3" }, products: [], sources: [] },
    ],
    appendix: { datasets: [], rules: [], verdicts: [{ ref: "s:H-001", status: "supported", record: "../../hypotheses/H-001.yaml" }] },
  }
  return { root, study, paper, index }
}

test("typesetPaper writes the sections in outline order with numbers and citations read from the study", () => {
  const { paper, index } = paperFixture()
  const out = typesetPaper(paper, index, { authors: ["Ada Lovelace"] })
  const at = (text) => out.typ.indexOf(text)
  // PS-10 stands second in the outline, so it is set second.
  assert.ok(at("[Introduction] <ps-1>") < at("[Tenth] <ps-10>") && at("[Tenth] <ps-10>") < at("[Results] <ps-2>") && at("[Results] <ps-2>") < at("#heading(level: 2)[Sub] <ps-2-1>"))
  assert.match(out.typ, /#set document\(title: "A demo paper", author: \("Ada Lovelace",\)\)/)
  assert.match(out.typ, /#set text\(size: 11pt, lang: "en"\)/)
  assert.match(out.typ, /#strong\[No counterexample in 2000 triples\.\]/)
  assert.match(out.typ, /The rate is 31\.5% \(#cite\(label\("s:S-001"\)\)\)\./)
  assert.match(out.typ, /#heading\(level: 3, numbering: none, outlined: false\)\[Detail\]/)
  assert.match(out.typ, /A missing value: \?\./)
  // A cell shows the value in the column's format; the text writes the unit itself.
  assert.doesNotMatch(out.typ, /triples triples/)
  // The abstract goes under the title block, without a heading of its own.
  assert.ok(at("[Abstract]") < at("We sum it up.") && at("We sum it up.") < at("[Introduction] <ps-1>"))
  assert.doesNotMatch(out.typ, /<ps-3>/)
  // The placement names the chart, so the output named after it is taken, not the first; the product without one stands in with its table, and says so.
  assert.match(out.typ, /image\("figures\/s-P-001-rate\.png", width: 85%, alt: "One bar per domain"\),\n {2}caption: \[Rate by domain\]/)
  assert.deepEqual(
    out.assets.map((a) => a.to),
    ["figures/s-P-001-rate.png"],
  )
  assert.ok(existsSync(out.assets[0].from))
  assert.match(out.typ, /table\.header\(\[Domain\], \[max\]\)/)
  assert.ok(out.notes.some((n) => n.includes("s:P-002 declares charts but has no drawn chart output")))
  assert.ok(out.notes.some((n) => n.includes("{{cell:s:P-001#nope@n}} has no recorded value")))
  assert.ok(out.notes.some((n) => n.includes("s:S-002 is listed by the paper but never cited")))
  // Only cited sources are in the references, and the appendix lists the verdicts and the data tables.
  assert.match(out.bib, /^@online\{s:S-001,/)
  assert.doesNotMatch(out.bib, /S-002/)
  assert.match(out.typ, /#bibliography\("references\.bib", title: \[References\], style: "ieee"\)/)
  assert.match(out.typ, /\[s:H\\-001\], \[Addition is associative\], \[supported\]/)
  // The appendix leaves out the table the body has shown, and a table puts the unit of a column in its header.
  assert.match(out.typ, /== Data tables/)
  const appendixText = out.typ.slice(at("<appendix>"))
  assert.doesNotMatch(appendixText, /table\.header\(\[Domain\], \[max\]\)/)
  assert.match(appendixText, /\[n \(triples\)\]/)
  assert.doesNotMatch(typesetPaper(paper, index, { noAppendix: true }).typ, /Appendix/)
})

test("an own section sets its blocks after its text, and a table it shows leaves the appendix", () => {
  const { paper, index } = paperFixture()
  const tenth = index.sections.find((s) => s.id === "PS-10")
  tenth.content.blocks = [
    { product: "s:P-001", as: "chart", chart: "rate" },
    { product: "s:P-001", as: "table" },
    { product: "s:P-009", as: "table" },
  ]
  const out = typesetPaper(paper, index)
  const text = out.typ.indexOf("A missing value")
  const after = out.typ.slice(text, out.typ.indexOf("<appendix>"))
  assert.ok(text >= 0)
  assert.match(after, /image\("figures\/s-P-001-rate\.png", width: 85%/)
  assert.ok(after.indexOf("image(") >= 0 && after.indexOf("image(") < after.indexOf("[n (triples)]"), "the chart, then the table")
  assert.doesNotMatch(out.typ.slice(out.typ.indexOf("<appendix>")), /\[n \(triples\)\]/)
  assert.ok(out.notes.includes("PS-10: s:P-009 is not in the export index."))
})

test("the typeset command writes into --out from a given index and leaves the paper and the study alone", () => {
  const { root, study, paper, index } = paperFixture()
  const indexFile = join(root, "index.json")
  writeFileSync(indexFile, JSON.stringify(index))
  const before = readdirSync(paper).sort()
  const out = join(root, "out")
  const stdout = execFileSync(process.execPath, ["src/typeset/main.ts", paper, "--out", out, "--index", indexFile, "--no-pdf", "--style", "apa"], { encoding: "utf8" })
  assert.match(stdout, /wrote .*paper\.typ and references\.bib, 1 figure/)
  assert.deepEqual(readdirSync(out).sort(), ["figures", "notes.md", "paper.typ", "references.bib"])
  assert.match(readFileSync(join(out, "paper.typ"), "utf8"), /style: "apa"/)
  assert.match(readFileSync(join(out, "notes.md"), "utf8"), /never cited/)
  assert.deepEqual(readdirSync(paper).sort(), before)
  assert.ok(!existsSync(join(study, "paper.typ")))
})

test("the typeset command refuses a folder without PAPER.yaml", () => {
  const dir = mkdtempSync(join(tmpdir(), "viewer-typeset-"))
  assert.throws(
    () => execFileSync(process.execPath, ["src/typeset/main.ts", dir, "--out", join(dir, "out"), "--no-pdf"], { stdio: "pipe" }),
    (e) => e.status === 2,
  )
})
