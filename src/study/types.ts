// The shapes the viewer reads from `paperflow ... --json`. Only the fields the pages use are named; everything else is passed over.

/** The kinds of object come from the Paperflow metamodel (see metamodel.ts). */
import type { Kind } from "./generated/metamodel-shared.ts"

export type { Kind }

export interface Obj<T = Record<string, unknown>> {
  id: string
  kind: Kind
  file: string
  data: T
}

export interface Issue {
  code: string
  severity: string
  id?: string
  file?: string
  message: string
}

export interface Basis {
  source: string
  role?: string
  locator?: string
  claim?: string
  quote?: string
}

export interface RuleTest {
  id: string
  /** The question this test answers. */
  question?: string
  product: string
  where?: Record<string, unknown>
  field: string
  op: string
  value?: unknown
}

export interface HypothesisData {
  id: string
  title: string
  statement?: string
  prediction?: string
  drafted_by?: string
  drafted_at?: string
  lifecycle?: string
  registered_at?: string
  basis?: Basis[]
  expects?: string[]
  report_slot?: string
  decision_rule?: {
    version?: number
    frozen_at?: string
    frozen_by?: string
    frozen_sha256?: string
    /** The questions the hypothesis is split into. Frozen with the rule. */
    questions?: string[]
    tests?: RuleTest[]
    support_if?: unknown
    refute_if?: unknown
  }
  changes?: { date?: string; what?: string; why?: string; version?: number }[]
  verdict?: { status: string; judged_by?: string; judged_at?: string; evidence?: string[]; reasons?: string }
  /** The research goes ahead without an established innovation, on purpose. */
  innovation_waiver?: { by: string; date: string; reason: string }
}

/** What is new about a hypothesis, and the search of existing work behind it. */
export interface InnovationData {
  id: string
  title: string
  statement?: string
  hypothesis?: string
  /** `advance` goes beyond named prior work; `new` opens something no prior work addresses. */
  type?: string
  drafted_by?: string
  drafted_at?: string
  status?: string
  superseded_by?: string
  search?: { where: string; query: string; date?: string; by?: string; result?: string }[]
  prior_work?: { source: string; done?: string; difference?: string }[]
  /** `result` is `not_done`, `done` or `unclear`, as a member judged it. */
  assessment?: { result: string; by?: string; date?: string; reasons?: string }
}

export interface QuestionData {
  id: string
  title: string
  question?: string
  hypothesis?: string
  approach?: string
  drafted_by?: string
  drafted_at?: string
  status?: string
  superseded_by?: string
  data_needs?: string[]
}

export interface Column {
  name: string
  type?: string
  role?: string
  unit?: string
  format?: string
  label?: string
}

/** A chart a product declares in `charts` (checked by `paperflow validate`, E-CHART), or a default the viewer chooses. */
export interface ChartSpec {
  id: string
  type: string
  intent?: string
  title: string
  alt: string
  x: { column: string; scale?: string; label?: string }
  y: { column: string; label?: string; axis?: string; low?: string; high?: string }[]
  series?: string
  size?: string
  interval?: string
  axes?: { y?: { label?: string; scale?: string; zero?: boolean }; y2?: { label?: string; scale?: string; zero?: boolean } }
  references?: { axis: string; value: number; label: string }[]
  /** Keeps only the rows with these cells. */
  where?: Record<string, unknown>
}

export interface SourceData {
  id: string
  type?: string
  status?: string
  csl?: { title?: string; "container-title"?: string; author?: { family?: string; given?: string }[]; issued?: { "date-parts"?: number[][] } }
  url?: string
  accessed?: string
  copy?: { file?: string; sha256?: string; text?: string }
  license_note?: string
  verified?: { status?: string; by?: string; date?: string; method?: string }
  tags?: string[]
}

export interface DatasetData {
  id: string
  title: string
  status?: string
  /** Datasets this one is derived from, for example the raw recordings two questions share. */
  derived_from?: string[]
  method?: { protocol?: string; cites?: { source: string; role?: string }[]; collect?: string; params?: Record<string, unknown> }
  runs?: string
  collected_at?: string
  collected_by?: string
  raw?: { storage?: string; readonly?: boolean; uri?: string }
  manifest?: string
  tables?: { name: string; file: string; key?: string[]; columns?: Column[] }[]
  derive?: { rules?: string[]; command?: string }
}

export interface RuleData {
  name: string
  version?: number
  status?: string
  params?: Record<string, unknown>
  definitions?: Record<string, unknown>
  cites?: { source: string; role?: string }[]
  changes?: { date?: string; what?: string; why?: string; version?: number }[]
}

export interface ProductEnvelope {
  id: string
  kind?: string
  title: string
  question?: string
  tests?: string[]
  answers?: string[]
  inputs?: { ref: string; sha256?: string }[]
  rules?: { name: string; version?: number }[]
  code?: { path?: string; commit?: string }
  built_by?: string
  params?: Record<string, unknown>
  outputs?: { role: string; path: string; sha256?: string }[]
  key?: string[]
  columns?: Column[]
  charts?: ChartSpec[]
  limits?: { text: string; severity: string }[]
  status?: string
  status_note?: string
  built_at?: string
}

export interface ProductData {
  declared?: { id: string; kind?: string; status?: string; inputs?: string[]; rules?: string[]; tests?: string[]; answers?: string[] }
  envelope?: ProductEnvelope
}

export interface SectionData {
  id: string
  title: string
  status?: string
  opening?: string
  answers?: string[]
  uses?: string[]
  blocks?: { product?: string; as?: string; chart?: string; text?: string; collapsed?: boolean }[]
  written_by?: string
  written_at?: string
}

export interface StageEntry {
  id: string
  title: string
  stage: string
  skill: string
  reason: string
  /** The planned assignee and due date of the current stage, when the plan sets them (`paperflow status`). */
  assignee?: string
  due?: string
}

export interface TeamMember {
  id: string
  name?: string
  role?: string
  /** YYYY-MM-DD. */
  from: string
  /** YYYY-MM-DD. Absent while the member is still in the team. */
  to?: string
}

/** The team of the study (`TEAM.yaml`, in the study or a shared file named by `STUDY.yaml`). */
export interface Team {
  file: string
  name?: string
  members: TeamMember[]
}

/** One stage of one hypothesis in the schedule: the planned period, the recorded work and who finished the stage. Dates are YYYY-MM-DD. */
export interface ScheduleRow {
  hypothesis: string
  title: string
  stage: string
  state: "finished" | "current" | "waiting"
  assignee?: string
  start?: string
  due?: string
  started?: string
  note?: string
  finishedBy: string[]
  finishedAt?: string
}

/** `paperflow schedule --json`: one row per stage per active hypothesis. `team` is null when the study has no team, or when its team file cannot be read (`teamError` says so). */
export interface Schedule {
  study: string
  team: Team | null
  teamError?: string
  rows: ScheduleRow[]
}

export interface StudyInfo {
  name: string
  title: string
  purpose?: string
  language?: string
}

/** A product placed after the own text of a paper section: `{product: assoc:P-001, as: chart, chart: rate}`. */
export interface PaperBlock {
  product: string
  as: string
  chart?: string
}

/** One section of a paper, from `paperflow paper status` and `outline.yaml`. */
export interface PaperSection {
  id: string
  title: string
  kind: string
  /** `report` takes a report section as it is, `override` replaces one with its own text, `own` is the paper's own text. */
  content: "report" | "override" | "own"
  written: boolean
  /** `alias:ID` of the report section a `report` section takes, or the one an `override` replaces. */
  from?: string
  /** The heading of its own text in `text.md` (lower case), when it has its own text. */
  anchor?: string
  /** `answers` and `uses` as `alias:ID`. */
  answers: string[]
  uses: string[]
  /** Products an own text shows after the text, in order, with the product as `alias:ID` (`blocks` in `outline.yaml`). A `report` section has none: it shows its report section's blocks. */
  blocks: PaperBlock[]
  /** The text changed since the latest snapshot. */
  changed: boolean
}

export interface PaperReview {
  id: string
  on?: string
  label?: string
  /** `ai` for a comment from an AI reviewer (`paperflow paper ai-review`), `human` otherwise. */
  reviewer: "human" | "ai"
  /** The program that played the AI reviewer, such as `claude`. */
  agent?: string
  /** The model the AI reviewer ran on, when its own agent answered. */
  model?: string
  gist: string
  concerns: string[]
  disposition: string
  response?: string
  changes: string[]
  resolved_in?: string
}

/** A change an item lists, classed by `paperflow paper status` against the version its revision starts from, and what lies downstream of it. The viewer never classes a change itself. */
export interface PaperChange {
  ref: string
  /** `added`, `newly_used`, `modified`, `unchanged`, `removed` or `unused`; null when the CLI could not class it. */
  class: string | null
  downstream: string[]
}

/** One work item of a revision: why a change was made (`internal` reasons are not published), the comments it answers and what it changed. */
export interface PaperRevisionItem {
  id: string
  status: string
  visibility: string
  owner?: string
  comments: string[]
  reason: string
  changes: PaperChange[]
}

/** The work from one snapshot (`from`) to the next (`version`). `open` is the one being worked on. */
export interface PaperRevision {
  version: string
  from: string
  open: boolean
  items: PaperRevisionItem[]
}

/** One snapshot in the history: the tag that pins it in Git when there is one, and whether it was forced over uncommitted changes. */
export interface PaperVersion {
  version: string
  based_on: string | null
  dirty: boolean
  tag: string | null
}

/** A paper that was read. It sits beside the studies it draws on and the viewer never writes to it. */
export interface PaperModel {
  /** Absolute path of the paper root (has PAPER.yaml). */
  dir: string
  /** Unique, URL-safe, from the paper name. Names its pages. */
  slug: string
  name: string
  title: string
  venue?: string
  language?: string
  /** Alias to the path PAPER.yaml gives, and the aliases whose path is the mounted study. A reference with another alias cannot be followed. */
  studies: Record<string, string>
  mounted: string[]
  claim?: string
  selected: { ref: string; role: string }[]
  excluded: { ref: string; reason?: string }[]
  unaccounted: string[]
  materials: { ref: string; role: string; note?: string }[]
  sections: PaperSection[]
  /** The paper's own text, by lower-case section anchor (`ps-1`). */
  text: Map<string, string>
  reviews: PaperReview[]
  /** Versions of the snapshots, oldest first, and the latest one. */
  snapshots: string[]
  snapshot: string | null
  changedSinceSnapshot: string[]
  /** The snapshots and the revisions between them, from `paper status`; undefined with a CLI older than revisions. */
  history?: { snapshots: PaperVersion[]; revisions: PaperRevision[] }
  /** The version each comment was settled in, derived by the CLI from the revisions. */
  settled: Record<string, string>
  issues: Issue[]
  /** The typeset PDF, or why there is none. Set by the site (src/typeset/site.ts); a paper read without it has no PDF on its pages. */
  pdf?: PaperPdf
}

export type PaperPdf = { file: string; version: string; notes: string[] } | { reason: string }

/** A paper that could not be read: shown as a state, never a crash. */
export interface PaperProblem {
  dir: string
  message: string
}

/** One block of a poster panel, as `paperflow poster status` lays it out. */
export type PosterBlock = { heading?: string } & (
  | { type: "text"; file: string; anchor: string; style: string }
  | { type: "stats"; items: { value: string; label: string }[] }
  | { type: "product"; product: string; as: string; chart?: string }
  | { type: "hypotheses"; items: { ref: string; label: string; status: string | null }[] }
  | { type: "asset"; path: string; alt: string }
  | { type: "row"; blocks: PosterBlock[] }
)

export interface PosterHeader {
  name: string
  title: string
  subtitle?: string
  language?: string
  event?: string
  authors: string[]
  credits?: string
  footer?: string
  format?: { width: number; height: number; unit: string }
  theme?: { primary?: string; accent?: string; logo?: string }
  preliminary?: string
}

/** What `paperflow poster status --json` prints. Paths are relative to the poster root. */
export interface PosterStatus {
  poster: PosterHeader | null
  panels: { title: string; blocks: PosterBlock[] }[]
  products: { ref: string; record: string; files: { role: string; path: string }[] }[]
  sources: { ref: string; record: string }[]
  studies: string[]
  notOk: { ref: string; state: string; message: string }[]
  snapshot: string | null
  changedSinceSnapshot: string[] | null
  errors: number
  warnings: number
}

/** A poster that was read. It sits beside the studies it draws on and the viewer never writes to it. */
export interface PosterModel {
  /** Absolute path of the poster root (has POSTER.yaml). */
  dir: string
  /** Unique, URL-safe, from the poster name. Names its pages. */
  slug: string
  status: PosterStatus & { poster: PosterHeader }
  issues: Issue[]
  /** Folders its files may be read from: the root and the studies it names. */
  roots: string[]
  /** The aliases in POSTER.yaml that are the attached study: only those references can be followed. */
  mounted: string[]
}

/** A poster that could not be read: shown as a state, never a crash. */
export interface PosterProblem {
  dir: string
  message: string
}

/** A mounted study that was read. Files are read lazily through `read`, so a page never holds more than it shows. */
export interface StudyModel {
  root: string
  info: StudyInfo
  objects: Obj[]
  /** `validate` issues: errors and warnings. */
  issues: Issue[]
  /** Recorded verdicts, stale products and the stage of each hypothesis. */
  stale: { id: string; reason: string }[]
  stages: { next: string; hypotheses: StageEntry[] }
  verify: { ok: boolean; checked: number; issues: Issue[] }
  report: { title?: string; text: Map<string, string> }
  papers: PaperModel[]
  paperProblems: PaperProblem[]
  posters: PosterModel[]
  posterProblems: PosterProblem[]
  /** The schedule and team, when the CLI has the `schedule` command. Absent with an older CLI, or when it failed (`scheduleProblem` says why). */
  schedule?: Schedule
  scheduleProblem?: string
}

export type StudyState = { state: "ok"; model: StudyModel } | { state: "empty"; message: string } | { state: "error"; message: string; issues?: Issue[] }
