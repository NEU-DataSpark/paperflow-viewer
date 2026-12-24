import starlight from "@astrojs/starlight"
import { defineConfig } from "astro/config"

// The site is written from the Paperflow study mounted at STUDY_DIR (see src/loaders/study.ts) and follows it while the dev server runs.
// SITE_BASE lets the output be served below a path, for example GitHub Pages. WATCH_POLL=1 polls for changes, which a network mount or a container volume may need.
export default defineConfig({
  base: process.env.SITE_BASE ?? "/",
  outDir: process.env.OUT_DIR ?? "dist",
  devToolbar: { enabled: false },
  vite: { server: { watch: process.env.WATCH_POLL ? { usePolling: true, interval: 500 } : undefined } },
  integrations: [
    starlight({
      title: "Paperflow Viewer",
      description: "Read a Paperflow study: sources, hypotheses, questions, data, rules, products, verdicts and the report, and the papers and posters that draw on it.",
      customCss: ["./src/styles/viewer.css", "./src/styles/blocks.css", "./src/styles/docs.css"],
      // The title sets the ID of a record apart; the header links the key documents; the theme switch is three buttons with a reveal (src/components).
      components: { PageTitle: "./src/components/PageTitle.astro", SocialIcons: "./src/components/SocialIcons.astro", ThemeSelect: "./src/components/ThemeSelect.astro" },
      // Deferred scripts run in this order, so Chart.js (src/pages/vendor/chart.umd.js.ts) is defined before public/charts.js draws.
      head: ["viewer", "map-views", "map", "blocks", "vendor/chart.umd", "charts"].map((name) => ({
        tag: "script",
        attrs: { src: `${(process.env.SITE_BASE ?? "/").replace(/\/$/, "")}/${name}.js`, defer: true },
      })),
      pagination: false,
      sidebar: [
        {
          label: "Progress",
          items: [
            { label: "Map", slug: "index" },
            { label: "Overview", slug: "overview" },
            { label: "Team", slug: "team" },
            { label: "Schedule", slug: "schedule" },
          ],
        },
        {
          label: "Records",
          items: [
            { label: "Sources", collapsed: true, items: [{ autogenerate: { directory: "sources" } }] },
            { label: "Hypotheses", collapsed: true, items: [{ autogenerate: { directory: "hypotheses" } }] },
            { label: "Innovations", collapsed: true, items: [{ autogenerate: { directory: "innovations" } }] },
            { label: "Questions", collapsed: true, items: [{ autogenerate: { directory: "questions" } }] },
            { label: "Data", collapsed: true, items: [{ autogenerate: { directory: "data" } }] },
            { label: "Rules", collapsed: true, items: [{ autogenerate: { directory: "rules" } }] },
            { label: "Products", collapsed: true, items: [{ autogenerate: { directory: "products" } }] },
            { label: "Verdicts", slug: "verdicts" },
          ],
        },
        {
          label: "Outputs",
          items: [
            { label: "All outputs", slug: "outputs" },
            { label: "Report", slug: "report" },
            { label: "Presentation", slug: "presentation" },
            { label: "Papers", collapsed: true, items: [{ autogenerate: { directory: "papers", collapsed: true } }] },
            { label: "Posters", collapsed: true, items: [{ autogenerate: { directory: "posters", collapsed: true } }] },
          ],
        },
      ],
    }),
  ],
})
