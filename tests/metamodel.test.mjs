import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { KINDS } from "../src/study/generated/metamodel-shared.ts"
import { isRetired, linkRefs, linkTargets, refText } from "../src/study/metamodel.ts"

test("the copy of the metamodel imports nothing, so it works without a Paperflow checkout", () => {
  const text = readFileSync(new URL("../src/study/generated/metamodel-shared.ts", import.meta.url), "utf8")
  assert.doesNotMatch(text, /^import /m)
  assert.deepEqual(KINDS, ["source", "hypothesis", "innovation", "question", "dataset", "rule", "product", "section"])
})

test("an object is retired by the field its kind uses", () => {
  assert.equal(isRetired({ id: "H-001", kind: "hypothesis", file: "", data: { lifecycle: "retired", status: "active" } }), true)
  assert.equal(isRetired({ id: "H-002", kind: "hypothesis", file: "", data: { status: "retired" } }), false)
  assert.equal(isRetired({ id: "Q-001", kind: "question", file: "", data: { status: "retired" } }), true)
  assert.equal(isRetired({ id: "P-001", kind: "product", file: "", data: { declared: { status: "retired" } } }), true)
  assert.equal(isRetired({ id: "P-002", kind: "product", file: "", data: { envelope: { status: "retired" } } }), false)
})

test("a reference is read from every field that holds it, once, in order", () => {
  const product = { id: "P-001", kind: "product", file: "", data: { declared: { answers: ["Q-002"], rules: ["r@2"] }, envelope: { answers: ["Q-001", "Q-002"], rules: [{ name: "q" }] } } }
  assert.deepEqual(linkTargets(product, "answers"), ["Q-002", "Q-001"])
  assert.deepEqual(linkTargets(product, "rules"), ["r", "q"])
  const section = { id: "R-1", kind: "section", file: "", data: { uses: ["P-001"], blocks: [{ text: "no product" }, { product: "P-002" }, { product: "P-001" }] } }
  assert.deepEqual(linkTargets(section, "uses"), ["P-001", "P-002"])
  assert.deepEqual(linkTargets({ id: "R-2", kind: "section", file: "", data: {} }, "uses"), [])
  assert.throws(() => linkTargets(section, "basis"), /no 'basis' reference for section/)
})

test("a versioned reference keeps its version, whether written `name@3` or in a field beside the name", () => {
  const product = (declared, envelope) => ({ id: "P-001", kind: "product", file: "", data: { declared: { rules: declared }, envelope: { rules: envelope } } })
  assert.deepEqual(linkRefs(product(["r@2"], [{ name: "r", version: 2 }]), "rules"), [{ id: "r", version: "2" }])
  assert.deepEqual(linkRefs(product(["r@3"], [{ name: "r", version: 2 }]), "rules").map(refText), ["r@3", "r@2"])
  assert.deepEqual(linkRefs(product([], [{ name: "q", version: 1 }, { name: "s" }]), "rules").map(refText), ["q@1", "s"])
  assert.deepEqual(linkTargets(product(["r@3"], [{ name: "r", version: 2 }]), "rules"), ["r"])
  const dataset = { id: "D-001", kind: "dataset", file: "", data: { derive: { rules: ["equality@2", "plain"] } } }
  assert.deepEqual(linkRefs(dataset, "derive-rules"), [{ id: "equality", version: "2" }, { id: "plain" }])
})
