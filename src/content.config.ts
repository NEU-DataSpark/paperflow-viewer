import { defineCollection } from "astro:content"
import { z } from "astro/zod"
import { docsSchema } from "@astrojs/starlight/schema"

import { studyLoader } from "./loaders/study.ts"

/** The sheet of a poster, carried by its overview page for src/pages/posters/[poster]/sheet.astro. */
const pfSheet = z.object({ slug: z.string(), title: z.string(), lang: z.string(), page: z.string(), html: z.string() }).optional()
/** The typeset PDF of a paper, carried by its overview page for src/pages/papers/[paper]/paper.pdf.ts. */
const pfPdf = z.object({ slug: z.string(), file: z.string() }).optional()
/** The key documents of the study, carried by the outputs page for the header (src/components/SocialIcons.astro). */
const pfLinks = z.array(z.object({ label: z.string(), href: z.string(), title: z.string().optional(), newTab: z.boolean().optional() })).optional()
const dirs = (value: string | undefined) => (value ?? "").split(":").filter(Boolean)

// The pages are not files: they are written from the study mounted at STUDY_DIR, and written again when it changes.
export const collections = {
  docs: defineCollection({
    loader: studyLoader({
      studyDir: process.env.STUDY_DIR ?? "/study",
      bin: process.env.PAPERFLOW_BIN ?? "paperflow",
      typst: process.env.TYPST_BIN || "typst",
      paperDirs: dirs(process.env.PAPER_DIRS),
      posterDirs: dirs(process.env.POSTER_DIRS),
    }),
    schema: docsSchema({ extend: z.object({ pfSheet, pfPdf, pfLinks }) }),
  }),
}
