import { defineCollection } from "astro:content"
import { docsSchema } from "@astrojs/starlight/schema"

import { studyLoader } from "./loaders/study.ts"

// The pages are not files: they are written from the study mounted at STUDY_DIR, and written again when it changes.
export const collections = {
  docs: defineCollection({
    loader: studyLoader({ studyDir: process.env.STUDY_DIR ?? "/study", bin: process.env.PAPERFLOW_BIN ?? "paperflow", paperDirs: (process.env.PAPER_DIRS ?? "").split(":").filter(Boolean) }),
    schema: docsSchema(),
  }),
}
