import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

/**
 * A small study on disk and a stand-in for the Paperflow CLI that answers `--json` from fixed data, so the tests do not need the real CLI.
 * `revisions` gives the paper a second snapshot, comments on both and the revisions between them (implies `paper`).
 * `legacy` makes the stand-in an older CLI without the `schedule` command; `noTeam` makes the schedule name no team; `brokenTeam` makes it report a team file that cannot be read.
 * `poster` gives the study a poster in `posters/roadshow`, drawing on it as `demo`.
 */
export function fixture({ hostile = false, paper = false, poster = false, revisions = false, legacy = false, noTeam = false, brokenTeam = false, innovation = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), "viewer-study-"))
  writeFileSync(join(root, "STUDY.yaml"), "name: demo\ntitle: Demo study\npurpose: A study for tests\nlanguage: en\n")
  mkdirSync(join(root, "products", "P-001"), { recursive: true })
  mkdirSync(join(root, "presentation"), { recursive: true })
  writeFileSync(join(root, "products", "P-001", "data.csv"), "domain,n,rate\ninteger,2000,0.315\n")
  writeFileSync(join(root, "presentation", "report.yaml"), "title: Report of the demo\nsections: []\n")
  writeFileSync(join(root, "presentation", "text.md"), "## r-1\n\nWe drew {{cell:P-001#integer@n}} triples, rate {{cell:P-001#integer@rate}} ({{cite:S-001}}).\n")

  const title = hostile ? "<script>alert(1)</script> | pipe" : "Addition is associative"
  const objects = {
    "S-001": { id: "S-001", kind: "source", file: "sources/S-001/source.yaml", data: { id: "S-001", type: "web", csl: { title: "A source" }, verified: { status: "verified", by: "alice" } } },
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
        verdict: { status: "supported", judged_by: "bob", evidence: ["P-001"], reasons: "No counterexample." },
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
        drafted_by: "alice",
        drafted_at: "2026-12-01",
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
    "D-001": { id: "D-001", kind: "dataset", file: "data/D-001/dataset.yaml", data: { id: "D-001", title: "Triples", collected_at: "2026-12-02", collected_by: "alice" } },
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
          built_by: "alice",
          built_at: "2026-12-03",
          columns: [{ name: "rate", format: "0.0%" }],
          charts: [
            {
              id: "rate-by-domain",
              type: "bar",
              title: "Rate by domain",
              alt: "One bar per domain; the integer rate is above the 10% line.",
              x: { column: "domain" },
              y: [{ column: "rate" }],
              references: [{ axis: "y", value: 0.1, label: "H-001 threshold" }],
            },
          ],
          limits: [{ text: "Sample only", severity: "warn" }],
        },
      },
    },
    "R-1": {
      id: "R-1",
      kind: "section",
      file: "presentation/report.yaml",
      data: {
        id: "R-1",
        title: "Results",
        opening: "It holds in {{cell:P-001#integer@rate}} of the triples.",
        answers: ["H-001"],
        uses: ["P-001"],
        written_by: "bob",
        written_at: "2026-12-04",
        blocks: [{ text: "text.md#r-1" }, { product: "P-001", as: "table" }],
      },
    },
  }
  // An innovation of H-001 that goes beyond S-001, and a waiver on a second, draft hypothesis.
  if (innovation) {
    objects["I-001"] = {
      id: "I-001",
      kind: "innovation",
      file: "innovations/I-001.yaml",
      data: {
        id: "I-001",
        title: hostile ? "<script>alert(6)</script>" : "Checked on floating point",
        statement: "Nobody has counted the failures on this range.",
        hypothesis: "H-001",
        type: "advance",
        status: "active",
        search: [{ where: "OpenAlex", query: "associativity | floating point", date: "2026-11-30", by: "alice", result: "two close works" }],
        prior_work: [{ source: "S-001", done: "States the law.", difference: "Counts where it fails." }],
        assessment: { result: "not_done", by: "alice", date: "2026-11-30", reasons: "No count was found." },
      },
    }
    objects["H-002"] = {
      id: "H-002",
      kind: "hypothesis",
      file: "hypotheses/H-002.yaml",
      data: { id: "H-002", title: "It replicates", lifecycle: "draft", innovation_waiver: { by: "alice", date: "2026-12-05", reason: "A replication." } },
    }
  }
  const answers = {
    ls: { objects: Object.values(objects).map(({ id, kind, file, data }) => ({ id, kind, file, title: data.title ?? id })) },
    status: {
      stale: [],
      stages: { next: "data", hypotheses: [{ id: "H-001", title, stage: "products", skill: "paperflow product", reason: "no product built yet", assignee: "alice", due: "2026-12-20" }] },
    },
    validate: { issues: [{ code: "W-UNVERIFIED", severity: "warning", id: "S-001", file: "sources/S-001/source.yaml", message: "not verified" }] },
    verify: { ok: true, checked: 3, notChecked: [], issues: [] },
    // A team of two and the six stages of H-001: one stage late, one on time, one overdue (today is pinned at 2026-12-21 by the tests), two still to come.
    schedule: {
      study: "demo",
      ...(brokenTeam ? { teamError: "the team file TEAM.yaml cannot be read; run paperflow validate for the errors" } : {}),
      team:
        noTeam || brokenTeam
          ? null
          : {
              file: "../team/TEAM.yaml",
              name: "demo team",
              members: [
                { id: "alice", name: "Alice Example", role: "driver", from: "2026-09-01" },
                { id: "bob", role: "reviewer", from: "2026-09-01", to: "2027-01-31" },
              ],
            },
      rows: [
        { hypothesis: "H-001", title, stage: "questions", state: "finished", finishedBy: ["alice"] },
        {
          hypothesis: "H-001",
          title,
          stage: "rule",
          state: "finished",
          assignee: "alice",
          start: "2026-12-01",
          due: "2026-12-10",
          started: "2026-12-02",
          finishedBy: ["alice"],
          finishedAt: "2026-12-12",
        },
        { hypothesis: "H-001", title, stage: "data", state: "finished", assignee: "bob", start: "2026-12-11", due: "2026-12-15", started: "2026-12-11", finishedBy: ["bob"], finishedAt: "2026-12-14" },
        { hypothesis: "H-001", title, stage: "products", state: "current", assignee: "alice", start: "2026-12-16", due: "2026-12-20", started: "2026-12-17", finishedBy: [] },
        { hypothesis: "H-001", title, stage: "verdict", state: "waiting", assignee: "bob", start: "2027-01-04", due: "2027-01-08", finishedBy: [] },
        { hypothesis: "H-001", title, stage: "report", state: "waiting", finishedBy: [] },
      ],
    },
  }
  // A paper that draws on this study: `studies: {demo: ../..}` is the attached study.
  const paperAnswers = {}
  if (paper || revisions) {
    const dir = join(root, "papers", "demo-paper")
    mkdirSync(join(dir, "reviews"), { recursive: true })
    mkdirSync(join(dir, "snapshots"), { recursive: true })
    writeFileSync(
      join(dir, "PAPER.yaml"),
      `name: demo-paper\ntitle: ${hostile ? "<script>alert(2)</script>" : "A paper about addition"}\nschema_version: "1.0"\nlanguage: en\nvenue: Example only\nstudies:\n  demo: ../..\n  other: ../../../elsewhere\n`,
    )
    writeFileSync(join(dir, "scope.yaml"), "schema_version: '1.0'\nmain_claim: Addition is associative.\nselected:\n  - {ref: demo:H-001, role: result}\nexcluded: []\n")
    writeFileSync(join(dir, "materials.yaml"), "schema_version: '1.0'\nitems:\n  - {ref: demo:H-001, role: claim}\n  - {ref: demo:P-001, role: evidence, note: The table}\n")
    writeFileSync(
      join(dir, "outline.yaml"),
      "schema_version: '1.0'\nsections:\n  - {id: PS-1, title: Introduction, kind: introduction, text: 'text.md#ps-1', uses: [demo:S-001]}\n  - {id: PS-2, title: Results, kind: results, from: demo:R-1, answers: [demo:H-001]}\n  - {id: PS-3, title: Discussion, kind: discussion, text: 'text.md#ps-3', answers: [demo:H-001, other:H-009]}\n",
    )
    writeFileSync(
      join(dir, "text.md"),
      "## ps-1\n\nAddition is associative ({{cite:demo:S-001}}).\n\n## ps-3\n\nWe drew {{cell:demo:P-001#integer@n}} triples, {{cell:other:P-001#integer@n}} elsewhere.\n",
    )
    writeFileSync(join(dir, "reviews", "V-001.yaml"), "id: V-001\nschema_version: '1.0'\non: v1\nlabel: R1\ngist: The sample is small.\nconcerns: [demo:P-001, PS-3]\ndisposition: pending\n")
    writeFileSync(join(dir, "snapshots", "v1.yaml"), "schema_version: '1.0'\nversion: v1\nobjects: []\nsections: []\n")
    paperAnswers.status = {
      paper: "demo-paper",
      studies: ["demo", "other"],
      selected: [{ ref: "demo:H-001", role: "result" }],
      excluded: [],
      unaccounted: [],
      inventory: 2,
      unsorted: [],
      sections: [
        { id: "PS-1", title: "Introduction", kind: "introduction", content: "own", written: true },
        { id: "PS-2", title: "Results", kind: "results", content: "report", written: true },
        { id: "PS-3", title: "Discussion", kind: "discussion", content: "own", written: false },
      ],
      reviews: { pending: 1, addressed: 0, partly: 0, declined: 0 },
      snapshot: "v1",
      changedSinceSnapshot: ["PS-2"],
      errors: 0,
      warnings: 1,
    }
    if (revisions) {
      writeFileSync(join(dir, "snapshots", "v2.yaml"), "schema_version: '1.1'\nversion: v2\nbased_on: v1\nobjects: []\nsections: []\ndirty: true\n")
      writeFileSync(
        join(dir, "reviews", "V-002.yaml"),
        `id: V-002\nschema_version: '1.0'\non: v1\nlabel: R2\ngist: Show the sources.\nconcerns: [PS-1]\ndisposition: addressed\nresponse: Added one.\n`,
      )
      writeFileSync(join(dir, "reviews", "V-003.yaml"), "id: V-003\nschema_version: '1.0'\non: v2\nlabel: R1\ngist: Recheck the table.\nconcerns: [demo:P-001]\ndisposition: pending\n")
      Object.assign(paperAnswers.status, {
        snapshot: "v2",
        settled: { "V-002": "v2" },
        history: {
          snapshots: [
            { version: "v1", based_on: null, dirty: false, tag: "paper/demo-paper/v1" },
            { version: "v2", based_on: "v1", dirty: true, tag: null },
          ],
          revisions: [
            {
              version: "v2",
              from: "v1",
              open: false,
              items: [
                {
                  id: "A-1",
                  status: "done",
                  visibility: "public",
                  comments: ["V-002"],
                  reason: hostile ? "<img src=x onerror=alert(3)>" : "The reviewer asked for a source.",
                  changes: [{ ref: "demo:S-001", class: "added", downstream: ["PS-1"] }],
                },
                { id: "A-2", status: "done", visibility: "internal", comments: [], reason: "Tidied the wording.", changes: [{ ref: "PS-3", class: "modified", downstream: [] }] },
              ],
            },
            { version: "v3", from: "v2", open: true, items: [{ id: "A-1", status: "planned", visibility: "internal", owner: "alice", comments: ["V-003"], reason: "Rerun the table.", changes: [] }] },
          ],
        },
      })
    }
    paperAnswers.validate = { issues: [{ code: "W-UNVERIFIED", severity: "warning", id: "demo:S-001", file: "text.md", message: "demo:S-001 is cited in PS-1 but its source is not verified" }] }
  }
  const posterAnswers = {}
  if (poster) {
    const dir = join(root, "posters", "roadshow")
    mkdirSync(join(dir, "assets"), { recursive: true })
    mkdirSync(join(root, "sources", "S-001"), { recursive: true })
    writeFileSync(join(root, "sources", "S-001", "source.yaml"), "id: S-001\ncsl:\n  title: A source\n  author: [{family: Peano}]\n  issued: {date-parts: [[1889]]}\n")
    writeFileSync(join(root, "products", "P-001", "product.json"), JSON.stringify(objects["P-001"].data.envelope))
    writeFileSync(join(dir, "POSTER.yaml"), "name: roadshow\ntitle: Addition\nstudies:\n  demo: ../..\n")
    writeFileSync(
      join(dir, "text.md"),
      `## question\n\nDoes **order** matter? We drew {{cell:demo:P-001#integer@n}} triples ({{cite:demo:S-001}}).${hostile ? " <script>alert(4)</script> [go](javascript:alert(5))" : ""}\n\n## other\n\nNot shown.\n`,
    )
    writeFileSync(join(dir, "assets", "logo.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>')
    posterAnswers.status = {
      poster: { name: "roadshow", title, authors: ["Alice Example"], event: "Demo day", format: { width: 36, height: 24, unit: "in" }, theme: { primary: "#112233", accent: "red;}" } },
      panels: [
        {
          title: "Motivation",
          blocks: [
            { type: "text", heading: "The question", file: "text.md", anchor: "question", style: "plain" },
            { type: "hypotheses", items: [{ ref: "demo:H-001", label: title, status: "supported" }] },
            { type: "asset", path: "assets/logo.svg", alt: "Logo" },
            // Outside the poster and its studies: never read.
            { type: "asset", path: "../../../outside.svg", alt: "Outside" },
          ],
        },
        {
          title: "Results",
          blocks: [
            { type: "stats", items: [{ value: "{{cell:demo:P-001#integer@rate}}", label: "counterexample rate" }] },
            {
              type: "row",
              blocks: [
                { type: "product", product: "demo:P-001", as: "chart", chart: "rate-by-domain" },
                { type: "product", product: "demo:P-001", as: "table" },
              ],
            },
          ],
        },
      ],
      products: [{ ref: "demo:P-001", record: "../../products/P-001/product.json", files: [{ role: "data", path: "../../products/P-001/data.csv" }] }],
      sources: [{ ref: "demo:S-001", record: "../../sources/S-001/source.yaml" }],
      studies: ["demo"],
      notOk: [],
      snapshot: "v1",
      changedSinceSnapshot: [],
      errors: 0,
      warnings: 1,
    }
    posterAnswers.validate = { issues: [{ code: "W-UNVERIFIED", severity: "warning", id: "demo:S-001", file: "text.md", message: "not verified" }] }
  }
  const bin = join(root, "fake-paperflow.mjs")
  writeFileSync(
    bin,
    `const [cmd, id] = process.argv.slice(2)
const answers = ${JSON.stringify(answers)}
const paperAnswers = ${JSON.stringify(paperAnswers)}
const posterAnswers = ${JSON.stringify(posterAnswers)}
const objects = ${JSON.stringify(objects)}
if (cmd === "paper") process.stdout.write(JSON.stringify(paperAnswers[id] ?? {}))
else if (cmd === "poster") process.stdout.write(JSON.stringify(posterAnswers[id] ?? {}))
else if (cmd === "schedule" && ${legacy}) {
  process.stderr.write("error: unknown command 'schedule'\\n")
  process.exit(2)
} else if (cmd === "get") process.stdout.write(JSON.stringify(objects[id] ?? {}))
else process.stdout.write(JSON.stringify(answers[cmd] ?? {}))
`,
  )
  return { root, studyDir: root, bin }
}
