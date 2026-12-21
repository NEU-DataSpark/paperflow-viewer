import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

/** A small study on disk and a stand-in for the Paperflow CLI that answers `--json` from fixed data, so the tests do not need the real CLI. */
export function fixture({ hostile = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), "viewer-study-"))
  writeFileSync(join(root, "STUDY.yaml"), "name: demo\ntitle: Demo study\npurpose: A study for tests\nlanguage: en\n")
  mkdirSync(join(root, "products", "P-001"), { recursive: true })
  mkdirSync(join(root, "presentation"), { recursive: true })
  writeFileSync(join(root, "products", "P-001", "data.csv"), "domain,n,rate\ninteger,2000,0.315\n")
  writeFileSync(join(root, "presentation", "report.yaml"), "title: Report of the demo\nsections: []\n")
  writeFileSync(join(root, "presentation", "text.md"), "## r-1\n\nWe drew {{cell:P-001#integer@n}} triples, rate {{cell:P-001#integer@rate}} ({{cite:S-001}}).\n")

  const title = hostile ? "<script>alert(1)</script> | pipe" : "Addition is associative"
  const objects = {
    "S-001": { id: "S-001", kind: "source", file: "sources/S-001/source.yaml", data: { id: "S-001", type: "web", csl: { title: "A source" }, verified: { status: "verified", by: "llm" } } },
    "H-001": {
      id: "H-001",
      kind: "hypothesis",
      file: "hypotheses/H-001.yaml",
      data: {
        id: "H-001",
        title,
        statement: "It holds.",
        lifecycle: "registered",
        basis: [{ source: "S-001", role: "motivates", quote: "q" }],
        expects: ["P-001"],
        decision_rule: {
          version: 1,
          frozen_at: "2026-01-01",
          frozen_sha256: "a".repeat(64),
          questions: ["Q-001", "Q-002"],
          tests: [
            { id: "T1", question: "Q-001", product: "P-001", where: { domain: "integer" }, field: "rate", op: ">", value: 0.1 },
            { id: "T2", question: "Q-002", product: "P-001", where: { domain: "integer" }, field: "n", op: ">", value: 100 },
          ],
          support_if: { all: ["T1", "T2"] },
          refute_if: { any: [] },
        },
        verdict: { status: "supported", judged_by: "llm", evidence: ["P-001"], reasons: "No counterexample." },
      },
    },
    "Q-001": {
      id: "Q-001",
      kind: "question",
      file: "questions/Q-001.yaml",
      data: {
        id: "Q-001",
        title: "How often it holds",
        question: "In what share of triples does it hold?",
        hypothesis: "H-001",
        approach: "Count the triples where both orders agree.",
        status: "active",
        data_needs: ["D-001"],
      },
    },
    "Q-002": {
      id: "Q-002",
      kind: "question",
      file: "questions/Q-002.yaml",
      data: {
        id: "Q-002",
        title: "How many triples",
        question: "How many triples were drawn?",
        hypothesis: "H-001",
        approach: "Count the rows of the summary derived from the raw triples.",
        status: "active",
        data_needs: ["D-002"],
      },
    },
    "D-001": { id: "D-001", kind: "dataset", file: "data/D-001/dataset.yaml", data: { id: "D-001", title: "Triples" } },
    "D-002": { id: "D-002", kind: "dataset", file: "data/D-002/dataset.yaml", data: { id: "D-002", title: "Triple counts", derived_from: ["D-001"] } },
    equality: { id: "equality", kind: "rule", file: "rules/equality.yaml", data: { name: "equality", version: 2, params: {}, definitions: { equal: "exactly" } } },
    "P-001": {
      id: "P-001",
      kind: "product",
      file: "products/P-001/product.json",
      data: {
        declared: { id: "P-001", kind: "table", inputs: ["D-001", "D-002"], answers: ["Q-001", "Q-002"], rules: ["equality@2"], tests: ["H-001"] },
        envelope: {
          id: "P-001",
          title: "Results",
          status: "ok",
          key: ["domain"],
          outputs: [{ role: "data", path: "data.csv", sha256: createHash("sha256").update("domain,n,rate\ninteger,2000,0.315\n").digest("hex") }],
          kind: "table",
          columns: [{ name: "rate", format: "0.0%" }],
          limits: [{ text: "Sample only", severity: "warn" }],
        },
      },
    },
    "R-1": {
      id: "R-1",
      kind: "section",
      file: "presentation/report.yaml",
      data: { id: "R-1", title: "Results", opening: "Opening", answers: ["H-001"], uses: ["P-001"], blocks: [{ text: "text.md#r-1" }, { product: "P-001", as: "table" }] },
    },
  }
  const answers = {
    ls: { objects: Object.values(objects).map(({ id, kind, file, data }) => ({ id, kind, file, title: data.title ?? id })) },
    status: { stale: [], stages: { next: "rule", hypotheses: [{ id: "H-001", title, stage: "done", skill: "none", reason: "verdict recorded" }] } },
    validate: { issues: [{ code: "W-UNVERIFIED", severity: "warning", id: "S-001", file: "sources/S-001/source.yaml", message: "not verified" }] },
    verify: { ok: true, checked: 3, notChecked: [], issues: [] },
  }
  const bin = join(root, "fake-paperflow.mjs")
  writeFileSync(
    bin,
    `const [cmd, id] = process.argv.slice(2)
const answers = ${JSON.stringify(answers)}
const objects = ${JSON.stringify(objects)}
if (cmd === "get") process.stdout.write(JSON.stringify(objects[id] ?? {}))
else process.stdout.write(JSON.stringify(answers[cmd] ?? {}))
`,
  )
  return { root, studyDir: root, bin }
}
