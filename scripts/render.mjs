#!/usr/bin/env node
// Writes the presentation page of the mounted study into RENDER_DIR with the Paperflow CLI.
//   STUDY_DIR     root of the study (has STUDY.yaml). Default: /study
//   RENDER_DIR    folder that receives index.html. Default: .render
//   PAPERFLOW_BIN the CLI to run. Default: paperflow
// `paperflow render` refuses a study with errors: nothing is written and this script exits 1, so a broken study never produces a page.
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { join, resolve } from "node:path"

const studyDir = resolve(process.env.STUDY_DIR ?? "/study")
const renderDir = resolve(process.env.RENDER_DIR ?? ".render")
const bin = process.env.PAPERFLOW_BIN ?? "paperflow"

if (!existsSync(join(studyDir, "STUDY.yaml"))) {
  console.error(`No STUDY.yaml in ${studyDir}. Mount a Paperflow study there (docker run -v <study>:/study:ro) or set STUDY_DIR.`)
  process.exit(2)
}

const result = spawnSync(bin, ["render", studyDir, "--out-dir", renderDir], { stdio: "inherit" })
if (result.error) {
  console.error(`Could not run ${bin}: ${result.error.message}. Install the Paperflow CLI or set PAPERFLOW_BIN.`)
  process.exit(3)
}
process.exit(result.status ?? 3)
