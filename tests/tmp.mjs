import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

// Loaded with --import: every temporary folder of a test process goes under one root that is removed when it exits.
const root = mkdtempSync(join(tmpdir(), "viewer-run-"))
Object.assign(process.env, { TMPDIR: root, TEMP: root, TMP: root })
process.on("exit", () => rmSync(root, { recursive: true, force: true }))
