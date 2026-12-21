import { readFile } from "node:fs/promises"
import { join, resolve } from "node:path"

import type { APIRoute } from "astro"

// The rendered page is a complete, self-contained HTML document. It is passed through unchanged, so the viewer never changes what the study says.
const renderDir = resolve(process.env.RENDER_DIR ?? ".render")

export const GET: APIRoute = async () => {
  const html = await readFile(join(renderDir, "index.html"), "utf8")
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } })
}
