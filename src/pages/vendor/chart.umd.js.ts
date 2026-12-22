import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

// Chart.js as one browser script, served from the installed package so the site needs no CDN and the version follows the lockfile.
// The package exports only its ES modules, so the UMD build is found next to its main file. `public/charts.js` uses the global `Chart` it defines.
export const prerender = true

export async function GET(): Promise<Response> {
  const main = createRequire(join(process.cwd(), "package.json")).resolve("chart.js")
  const body = await readFile(join(dirname(main), "chart.umd.min.js"), "utf8")
  return new Response(body, { headers: { "Content-Type": "application/javascript; charset=utf-8" } })
}
