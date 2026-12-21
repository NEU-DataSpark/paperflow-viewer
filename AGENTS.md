# Paperflow Viewer: agent guide

For people, see `README.md`. This repository is a child repository of the NEU-DataSpark monorepo (`repos/paperflow-viewer`): commit inside it, never in the root repository. Commit on `main` and `git push origin main`; the NAS relays `main` to GitHub through `.gitea/workflows/sync-main.yml`. Never push to the `github` remote yourself.

Everything in this repository is in English: docs, code, comments and commit messages.

## What it is

A Docker image that attaches to a Paperflow study (mounted at `/study`) and serves it as an Astro and Starlight site. In `serve` mode it runs the Astro dev server and follows the study: the content loader watches the folder through the Vite watcher and reads the study again after a change. The viewer must not change what the study says: it arranges what the records say and never computes a product or judges a verdict. It does draw: the study map, charts, decision-rule gauges and popovers are made here from the records and never written back to the study. A drawing shows recorded values as they are; one test of a rule may be read against its product for display, but tests are never combined into a verdict. A change to a command's output belongs in `NEU-DataSpark/paperflow`.

## Layout

| Path | Purpose |
| --- | --- |
| `src/study/load.ts` | Reads the study through the Paperflow CLI (`--json`) and a few plain files. Never throws: a missing or broken study is a state (`empty`, `error`) |
| `src/study/pages.ts` | Turns the read study into pages (Markdown with a little HTML). The sections of the menu are `SECTIONS`; the home page `index` is the map (`template: splash`, its HTML has no blank lines) and `overview` holds the tables; study text is always escaped |
| `src/study/format.ts` | Display helpers: number formats, CSV, escaping |
| `src/derive/` | Pure functions from the read study to drawings: `graph.ts` (nodes, edges, stage, gaps, the tone of the gaps, what lies downstream of a hypothesis and what a node reads from and feeds, all read from the records; the columns are source, hypothesis, question, dataset, product, section, and an `answers` edge joins a question to a product that answers it), `map.ts` (layout and the map SVG; each card is drawn at three levels of detail, `pf-d-far`, `pf-d-mid`, `pf-d-near`, and `public/map.js` picks one by the zoom), `rules.ts` (a rule test read against its product, and its gauge), `charts.ts` (bar charts), `text.ts` (text measuring). They use classes, not colours (the colours are OKLCH tokens in `viewer.css`), and give the same bytes for the same study. Tested in `tests/derive.test.mjs` |
| `public/viewer.js` | Client script, loaded on every page: number popovers, sortable tables, in-browser hash check. No dependencies; it never changes a value |
| `public/map.js` | Client script of the home page (the map): drag, pan, zoom, semantic zoom, lineage highlight with flowing lines, inspector with buttons to the neighbours, find (key `F`; Starlight keeps `/` and Ctrl+K for the site search), arrow-key walking, minimap, animated tidy, positions kept in `localStorage`. Motion is off under `prefers-reduced-motion`. No dependencies (plain SVG, so the text stays real text and every node is a link); it never changes a value or writes to the study |
| `src/loaders/study.ts` | Astro content loader for the `docs` collection; watches the study and syncs on change |
| `src/content.config.ts`, `astro.config.mjs` | The collection and the Starlight sidebar. Every sidebar slug must have a page in every state, or Starlight fails (`messagePage` covers the states without a study) |
| `src/styles/viewer.css` | Badges, notes and figures |
| `Dockerfile`, `docker/entrypoint.sh` | Image: builds the CLI from `PAPERFLOW_REPO` at `PAPERFLOW_REF`, modes `serve` and `build` |
| `tests/` | `node --test` with a stand-in CLI (`tests/helpers.mjs`); the `.ts` sources are imported directly, so they use only syntax that Node can strip (no parameter properties, no enums) |
| `scripts/smoke-image.sh` | Runs a built image against a study in `build` and `serve` mode. `publish-image.yml` runs it against `paperflow-demo` before publishing; run it locally with `scripts/smoke-image.sh <image> <study-dir>` |
| `scripts/check-registry-neutrality.mjs` | Copy of the guard used in the other Paperflow repositories |
| `.gitea/workflows/sync-main.yml` | NAS to GitHub, `main` only. Needs the secret `GH_SYNC_TOKEN` |

Notes: pass `--no-registry` to `paperflow validate`, because the study may be mounted read-only and a write under `.paperflow/` would also trigger the watcher. A loader entry needs `rendered` (from `renderMarkdown`) and a `filePath` under `src/content/docs/`, or Starlight shows an empty page or fails to build the sidebar. Aside syntax (`:::note`) does not work in loader pages; use `note()` in `pages.ts`. The dev server reads the study again only when the study changes, not when these sources change: restart it after editing `src/study/` or `src/derive/`. Starlight adds a top margin between blocks of a page, so `viewer.css` resets it inside `.pf-map`.

## Commands

```bash
pnpm install
pnpm run check            # Vite Plus: no semicolons, printWidth 200
pnpm run typecheck
pnpm test
pnpm run check:registry   # lockfile and tracked files must not name a private mirror
```
