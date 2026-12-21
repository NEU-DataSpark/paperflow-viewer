import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

const script = new URL("../scripts/render.mjs", import.meta.url).pathname

await test("render.mjs fails with exit 2 when the mounted folder is not a study", () => {
  const dir = mkdtempSync(join(tmpdir(), "viewer-"))
  const r = spawnSync("node", [script], { env: { ...process.env, STUDY_DIR: dir }, encoding: "utf8" })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /No STUDY\.yaml/)
})

await test("render.mjs fails with exit 3 when the CLI cannot be run", () => {
  const dir = mkdtempSync(join(tmpdir(), "viewer-"))
  writeFileSync(join(dir, "STUDY.yaml"), "name: x\n")
  const r = spawnSync("node", [script], { env: { ...process.env, STUDY_DIR: dir, PAPERFLOW_BIN: join(dir, "missing") }, encoding: "utf8" })
  assert.equal(r.status, 3)
})
