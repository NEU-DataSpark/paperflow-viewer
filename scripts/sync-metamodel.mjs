// Copies the shared metamodel from a Paperflow checkout next to this repository (`../paperflow`, or `PAPERFLOW_DIR`).
// Paperflow generates the file from metamodel/study.pfm; the viewer keeps a copy so it builds without that checkout.
//   node scripts/sync-metamodel.mjs           copy it when it differs
//   node scripts/sync-metamodel.mjs --check   exit 1 when the copy differs
// Without a Paperflow checkout it keeps the copy and exits 0. The pre-commit hook (.githooks/pre-commit) runs it.
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const COPY = join(root, "src/study/generated/metamodel-shared.ts")
const paperflow = resolve(root, process.env.PAPERFLOW_DIR ?? "../paperflow")
const source = join(paperflow, "src/generated/metamodel-shared.ts")

if (!existsSync(source)) {
  console.log(`No Paperflow checkout with ${relative(paperflow, source)} at ${paperflow}; keeping the copy of the metamodel.`)
  process.exit(0)
}
const text = readFileSync(source, "utf8")
const copy = existsSync(COPY) ? readFileSync(COPY, "utf8") : undefined
if (copy === text) process.exit(0)
if (process.argv.includes("--check")) {
  console.error(`${relative(root, COPY)} differs from ${source}. Run \`pnpm sync:metamodel\`.`)
  process.exit(1)
}
writeFileSync(COPY, text)
console.log(`Copied the metamodel from ${source}.`)
