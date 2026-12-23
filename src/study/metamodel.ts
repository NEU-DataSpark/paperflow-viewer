import { SHARED_METAMODEL } from "./generated/metamodel-shared.ts"
import type { Obj } from "./types.ts"

// Per-kind facts of a study object, from the metamodel Paperflow generates (generated/metamodel-shared.ts, a copy: see scripts/sync-metamodel.mjs).
// Ask these instead of naming a field: which field marks a kind retired, and which fields hold a reference, live in Paperflow's metamodel/study.pfm.

export { KINDS, PREFIX, type Kind } from "./generated/metamodel-shared.ts"

/** The values at a path of the metamodel. A step ending in `[]` reads every element of a list. */
function read(value: unknown, path: readonly string[]): unknown[] {
  if (path.length === 0) return [value]
  if (value === null || typeof value !== "object") return []
  const [step = "", ...rest] = path
  const field = (value as Record<string, unknown>)[step.endsWith("[]") ? step.slice(0, -2) : step]
  if (!step.endsWith("[]")) return read(field, rest)
  return Array.isArray(field) ? field.flatMap((item) => read(item, rest)) : []
}

/** Whether the object is retired, by the field its kind uses for that. */
export function isRetired(object: Obj<unknown>): boolean {
  const { path, value } = SHARED_METAMODEL[object.kind].retired
  return read(object, path).includes(value)
}

/** The distinct IDs one reference of the object points to, from every field that holds it, in the order they appear. A versioned reference (`name@3`) gives the name. */
export function linkTargets(object: Obj<unknown>, rel: string): string[] {
  const link = SHARED_METAMODEL[object.kind].links.find((l) => l.rel === rel)
  if (link === undefined) throw new Error(`the metamodel declares no '${rel}' reference for ${object.kind}`)
  const values = link.paths.flatMap((path) => read(object, path)).filter((v): v is string => typeof v === "string" && v !== "")
  return [...new Set(link.versioned ? values.map((v) => v.split("@")[0] ?? v) : values)]
}
