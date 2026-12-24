import { resolve, sep } from "node:path"

import type { Loader } from "astro/loaders"

import { localDate } from "../derive/schedule.ts"
import { renderBlocks } from "../render/blocks.ts"
import { loadStudy } from "../study/load.ts"
import { buildPages, slug } from "../study/pages.ts"
import { drawSheet } from "../study/poster-sheet.ts"
import { typesetPapers } from "../typeset/site.ts"

export interface StudyLoaderOptions {
  /** Root of the study (has STUDY.yaml). It may change while the site runs. */
  studyDir: string
  /** The Paperflow CLI. */
  bin: string
  /** The Typst compiler, for the PDF of each paper. */
  typst: string
  /** Folders with papers besides `papers/` in the study. They are watched too. */
  paperDirs?: string[]
  /** Folders with posters besides `posters/` in the study. They are watched too. */
  posterDirs?: string[]
}

/** Paths inside the study that change without the study changing, or that Paperflow itself writes. Watching them would loop. */
const IGNORED = ["/.git/", "/.paperflow/", "/node_modules/", "/__pycache__/"]

/**
 * Fills the docs collection with one page per object of the mounted study.
 * While the dev server runs it watches the study folder and reads it again after a change, so objects that are added, edited or removed show up without a restart.
 */
export function studyLoader(options: StudyLoaderOptions): Loader {
  const root = resolve(options.studyDir)
  return {
    name: "paperflow-study",
    async load(context) {
      const { store, logger, watcher, config } = context
      let running = false
      let again = false

      const sync = async () => {
        const started = Date.now()
        const state = await loadStudy({ studyDir: root, bin: options.bin, paperDirs: options.paperDirs, posterDirs: options.posterDirs })
        if (state.state === "ok") await typesetPapers(state.model.papers, options.bin, options.typst)
        const pages = await buildPages(state, config.base)
        const seen = new Set<string>()
        for (const page of pages) {
          // The sheet of a poster is drawn here, where Astro's Markdown renderer is, and kept with the overview page for the sheet route.
          const sheet = page.poster ? await drawSheet(page.poster, async (markdown) => (await context.renderMarkdown(markdown)).html) : undefined
          const data = await context.parseData({
            id: page.id,
            data: {
              title: page.title,
              description: page.description,
              sidebar: { order: page.order, label: page.label },
              tableOfContents: page.template === "splash" ? false : undefined,
              template: page.template,
              ...(page.pdf ? { pfPdf: page.pdf } : {}),
              ...(page.links ? { pfLinks: page.links } : {}),
              ...(sheet && page.poster ? { pfSheet: { slug: slug(page.poster.slug), title: page.title, lang: page.poster.status.poster.language ?? "en", page: sheet.page, html: sheet.html } } : {}),
            },
          })
          seen.add(page.id)
          // Starlight reads the rendered HTML and its headings; the body is kept for tools that read the collection.
          const body = page.template === "splash" ? page.body : renderBlocks(page.body, { stack: page.layout === "reading" })
          const digest = context.generateDigest(`${JSON.stringify(data)}\n${body}`)
          const existing = store.get(page.id)
          if (existing?.digest === digest && existing.rendered) continue
          store.set({ id: page.id, data, body, filePath: `src/content/docs/${page.id}.md`, rendered: await context.renderMarkdown(body), digest })
        }
        for (const id of store.keys()) if (!seen.has(id)) store.delete(id)
        logger.info(`${state.state === "ok" ? `read ${state.model.objects.length} objects` : state.state} in ${Date.now() - started} ms`)
      }

      /** One read at a time; a change that arrives while reading is picked up by one more read afterwards. */
      const schedule = async () => {
        if (running) {
          again = true
          return
        }
        running = true
        try {
          do {
            again = false
            await sync()
          } while (again)
        } catch (error) {
          logger.error(`could not read the study: ${(error as Error).message}`)
        } finally {
          running = false
        }
      }

      await schedule()

      if (watcher) {
        let timer: NodeJS.Timeout | undefined
        const watched = [root, ...[...(options.paperDirs ?? []), ...(options.posterDirs ?? [])].map((d) => resolve(d))]
        watcher.add(watched)
        watcher.on("all", (_event, path) => {
          const full = resolve(path)
          if (!watched.some((dir) => full === dir || full.startsWith(dir + sep))) return
          if (IGNORED.some((part) => `${full}/`.includes(part))) return
          clearTimeout(timer)
          timer = setTimeout(() => void schedule(), 250)
        })
        logger.info(`watching ${watched.join(", ")}`)

        // Overdue and late are judged against the local day, so the pages are read again when the day changes, not only when the study does.
        let day = localDate(new Date())
        const dayTimer = setInterval(() => {
          const now = localDate(new Date())
          if (now === day) return
          day = now
          void schedule()
        }, 60_000)
        dayTimer.unref()
      }
    },
  }
}
