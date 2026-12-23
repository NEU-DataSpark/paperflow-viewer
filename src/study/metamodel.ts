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

/** One value of a reference: the ID it points to and, for a versioned reference, the version it names. */
export interface Ref {
  id: string
  version?: string
}

/** The distinct values of one reference of the object, from every field that holds it, in the order they appear. */
export function linkRefs(object: Obj<unknown>, rel: string): Ref[] {
  const link = SHARED_METAMODEL[object.kind].links.find((l) => l.rel === rel)
  if (link === undefined) throw new Error(`the metamodel declares no '${rel}' reference for ${object.kind}`)
  const refs = new Map<string, Ref>()
  const add = (id: unknown, version?: unknown) => {
    if (typeof id !== "string" || id === "") return
    const ref: Ref = (typeof version === "string" && version !== "") || typeof version === "number" ? { id, version: String(version) } : { id }
    refs.set(refText(ref), refs.get(refText(ref)) ?? ref)
  }
  link.paths.forEach((path, i) => {
    const field = link.versions[i]
    // The version sits beside the name: read the objects that hold both.
    if (field)
      for (const item of read(object, path.slice(0, -1)))
        if (item !== null && typeof item === "object") add((item as Record<string, unknown>)[path.at(-1) ?? ""], (item as Record<string, unknown>)[field])
    for (const value of field ? [] : read(object, path)) {
      if (!link.versioned || typeof value !== "string" || !value.includes("@")) add(value)
      else add(value.slice(0, value.indexOf("@")), value.slice(value.indexOf("@") + 1))
    }
  })
  return [...refs.values()]
}

/** A reference as it is written: `name@3` for a versioned one. */
export const refText = (ref: Ref) => (ref.version === undefined ? ref.id : `${ref.id}@${ref.version}`)

/** The distinct IDs one reference of the object points to, from every field that holds it, in the order they appear. A versioned reference (`name@3`) gives the name. */
export function linkTargets(object: Obj<unknown>, rel: string): string[] {
  return [...new Set(linkRefs(object, rel).map((r) => r.id))]
}
