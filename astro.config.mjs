import { defineConfig } from "astro/config"

// The site is one page: the presentation page that `paperflow render` writes for the mounted study (see src/pages/index.html.ts).
// SITE_BASE lets the output be served below a path, for example GitHub Pages.
export default defineConfig({
  base: process.env.SITE_BASE ?? "/",
  outDir: process.env.OUT_DIR ?? "dist",
  build: { format: "file" },
})
