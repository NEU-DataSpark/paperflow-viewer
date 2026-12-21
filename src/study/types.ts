// The shapes the viewer reads from `paperflow ... --json`. Only the fields the pages use are named; everything else is passed over.

export type Kind = "source" | "hypothesis" | "dataset" | "rule" | "product" | "section"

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
  lifecycle?: string
  registered_at?: string
  basis?: Basis[]
  data_needs?: string[]
  expects?: string[]
  report_slot?: string
  decision_rule?: {
    version?: number
    frozen_at?: string
    frozen_by?: string
    frozen_sha256?: string
    tests?: RuleTest[]
    support_if?: unknown
    refute_if?: unknown
  }
  changes?: { date?: string; what?: string; why?: string; version?: number }[]
  verdict?: { status: string; judged_by?: string; judged_at?: string; evidence?: string[]; reasons?: string }
}

export interface Column {
  name: string
  type?: string
  role?: string
  unit?: string
  format?: string
  label?: string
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
  serves?: string[]
  method?: { protocol?: string; cites?: { source: string; role?: string }[]; collect?: string; params?: Record<string, unknown> }
  runs?: string
  collected_at?: string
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
  inputs?: { ref: string; sha256?: string }[]
  rules?: { name: string; version?: number }[]
  code?: { path?: string; commit?: string }
  params?: Record<string, unknown>
  outputs?: { role: string; path: string; sha256?: string }[]
  key?: string[]
  columns?: Column[]
  limits?: { text: string; severity: string }[]
  status?: string
  status_note?: string
  built_at?: string
}

export interface ProductData {
  declared?: { id: string; kind?: string; status?: string; inputs?: string[]; rules?: string[]; tests?: string[] }
  envelope?: ProductEnvelope
}

export interface SectionData {
  id: string
  title: string
  status?: string
  opening?: string
  answers?: string[]
  uses?: string[]
  blocks?: { product?: string; as?: string; text?: string; collapsed?: boolean }[]
}

export interface StageEntry {
  id: string
  title: string
  stage: string
  skill: string
  reason: string
}

export interface StudyInfo {
  name: string
  title: string
  purpose?: string
  language?: string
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
}

export type StudyState = { state: "ok"; model: StudyModel } | { state: "empty"; message: string } | { state: "error"; message: string; issues?: Issue[] }
