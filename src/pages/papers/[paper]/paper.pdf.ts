import { readFile } from "node:fs/promises"

import type { APIContext } from "astro"
import { getCollection } from "astro:content"

// The typeset PDF of one paper (src/typeset/site.ts), at papers/<paper>/paper.pdf. A paper that has none gets no file.
export const prerender = true

const papers = () => getCollection("docs", (entry) => entry.data.pfPdf !== undefined)

export async function getStaticPaths() {
  return (await papers()).map((entry) => ({ params: { paper: entry.data.pfPdf!.slug } }))
}

export async function GET({ params }: APIContext): Promise<Response> {
  // Read here and not passed as props: while the site is served, the file changes with the paper.
  const pdf = (await papers()).find((entry) => entry.data.pfPdf!.slug === params.paper)?.data.pfPdf
  if (!pdf) return new Response("Not found", { status: 404 })
  return new Response(new Uint8Array(await readFile(pdf.file)), { headers: { "Content-Type": "application/pdf" } })
}
