# Paperflow Viewer: agent guide

For people, see `README.md`. This repository is a child repository of the NEU-DataSpark monorepo (`repos/paperflow-viewer`): commit inside it, never in the root repository. Commit on `main` and `git push origin main`; the NAS relays `main` to GitHub through `.gitea/workflows/sync-main.yml`. Never push to the `github` remote yourself.

Everything in this repository is in English: docs, code, comments and commit messages.

## What it is

A Docker image that attaches to a Paperflow study (mounted at `/study`) and serves it as an Astro and Starlight site. In `serve` mode it runs the Astro dev server and follows the study: the content loader watches the folder through the Vite watcher and reads the study again after a change. The viewer must not change what the study says: it arranges what the records say and never computes a product or judges a verdict. It does draw: the study map, charts, decision-rule gauges and popovers are made here from the records and never written back to the study. A drawing shows recorded values as they are; one test of a rule may be read against its product for display, but tests are never combined into a verdict. A change to a command's output belongs in `NEU-DataSpark/paperflow`.

## Layout

| Path | Purpose |
| --- | --- |
| `src/study/load.ts` | Reads the study through the Paperflow CLI (`--json`) and a few plain files. Never throws: a missing or broken study is a state (`empty`, `error`) |
| `src/study/cli.ts`, `src/study/text.ts` | Runs the Paperflow CLI with `--json` (a relative `PAPERFLOW_BIN` is read from where the viewer started, because the command also runs inside papers) and splits a text file at its `## id` headings |
| `src/study/papers.ts` | Finds and reads the papers (`papers/` in the study and `PAPER_DIRS`) through `paperflow paper status` and `paper validate` and a few plain files. Never throws: a paper that cannot be read is a `paperProblems` entry. It also works out which alias in `PAPER.yaml` is the attached study (`mounted`), because only those references can be followed |
| `src/study/paper-pages.ts` | The pages of the papers (`papers/index`, `papers/<slug>/index`, one page per section, `reviews`, `materials`). It imports from `pages.ts` and `pages.ts` imports it back; both only use each other at call time |
| `src/study/pages.ts` | Turns the read study into pages (Markdown with a little HTML). The sections of the menu are `SECTIONS`; the home page `index` is the map (`template: splash`, its HTML has no blank lines), `overview` holds the tables, `presentation` introduces the whole study from its records (what `paperflow readme` writes, plus the answers of the report; its numbers go to a map of its own, so they never join the table of numbers of the report), `team` and `schedule` hold the team and the plan (from `paperflow schedule`, with a note when the CLI has none). Overdue and late are compared with `today`, a parameter of `buildPages` (the local day of the render); study text is always escaped |
| `src/study/format.ts` | Display helpers: number formats, CSV, escaping |
| `src/derive/schedule.ts` | Pure functions of the schedule: `dateState` (overdue, late, on time, from the dates and a `today` the caller passes in), `localDate`, and `timeline` (the SVG of the planned and recorded work of each stage, one row per stage that has a person or a date). Tested in `tests/schedule.test.mjs` |
| `src/derive/` | Pure functions from the read study to drawings: `graph.ts` (nodes, edges, stage, gaps, the tone of the gaps, what lies downstream of a hypothesis and what a node reads from and feeds, all read from the records; the columns are source, hypothesis, question, dataset, product, section, and an `answers` edge joins a question to a product that answers it; a paper is not a column: its card and its section cards are the columns `paper` and `paper_section`, and the edges `paper` join a section to the report section it takes and to what it answers and uses), `map.ts` (layout and the map SVG; the papers go in a framed block after the last column, one frame each, and `.pf-edge-paper` lines are hidden by CSS until `public/map.js` lights them; each card is drawn at three levels of detail, `pf-d-far`, `pf-d-mid`, `pf-d-near`, and `public/map.js` picks one by the zoom), `rules.ts` (a rule test read against its product, and its gauge), `charts.ts` (bar charts), `text.ts` (text measuring), `theme.ts` (the theme hue of a hypothesis, a hash of its ID). They use classes, not colours (the colours are OKLCH tokens in `viewer.css`), and give the same bytes for the same study. Tested in `tests/derive.test.mjs` |
| `public/viewer.js` | Client script, loaded on every page: number popovers, sortable tables, in-browser hash check. No dependencies; it never changes a value |
| `src/render/blocks.ts` | The block renderer, run by the loader on every page except the map before the Markdown is rendered (Astro 7 renders with Sätteri, which has no rehype plugins, so it works on the Markdown text). It wraps each `##` section in `div.pf-sec` with a width hint (`data-span`, `data-weight`) so a wide container (`blocks.css`, container query at 64rem) can set short sections side by side. `pages.ts` writes the other blocks: a link to an object is an entity (`a.pf-ent`), a table is a grid (`.pf-grid`). Tested in `tests/blocks.test.mjs` |
| `public/blocks.js` | Client script, loaded on every page: peek cards for entities (an excerpt copied from the linked page), the same ID lit up elsewhere on the page, filter and row details for grids. No dependencies; it never changes a value |
| `public/map.js` | Client script of the home page (the map): drag, pan, zoom, semantic zoom, lineage highlight with flowing lines, inspector with buttons to the neighbours, find (key `F`; Starlight keeps `/` and Ctrl+K for the site search), arrow-key walking, minimap, animated tidy, positions kept in `localStorage`. Motion is off under `prefers-reduced-motion`. No dependencies (plain SVG, so the text stays real text and every node is a link); it never changes a value or writes to the study |
| `src/loaders/study.ts` | Astro content loader for the `docs` collection; watches the study and syncs on change, and reads it again when the local day changes (the overdue badges depend on it) |
| `src/content.config.ts`, `astro.config.mjs` | The collection and the Starlight sidebar. Every sidebar slug must have a page in every state, or Starlight fails (`messagePage` covers the states without a study) |
| `src/styles/viewer.css`, `src/styles/blocks.css` | Badges, notes and figures; the blocks of a page (sections, entities, peek card, grids) |
| `Dockerfile`, `docker/entrypoint.sh` | Image: builds the CLI from `PAPERFLOW_REPO` at `PAPERFLOW_REF` (stage `paperflow-src`), modes `serve` and `build` |
| `tests/` | `node --test` with a stand-in CLI (`tests/helpers.mjs`, which answers `schedule` too; `legacy` makes it an older CLI, `noTeam` a study without a team); the `.ts` sources are imported directly, so they use only syntax that Node can strip (no parameter properties, no enums) |
| `scripts/smoke-image.sh` | Runs a built image against a study in `build` and `serve` mode. `publish-image.yml` runs it against `paperflow-demo` before publishing; run it locally with `scripts/smoke-image.sh <image> <study-dir>` |
| `scripts/install-local.sh` | Builds the image from this working tree and a local Paperflow checkout (`../paperflow`, uncommitted changes included) and tags it `paperflow-viewer:local` in Docker or Podman. It replaces the Dockerfile stage `paperflow-src` with `--build-context paperflow-src=<dir>` (source under `<dir>/paperflow`); CI keeps the default stage, which fetches `PAPERFLOW_REF` |
| `scripts/check-registry-neutrality.mjs` | Copy of the guard used in the other Paperflow repositories |
| `.gitea/workflows/sync-main.yml` | NAS to GitHub, `main` only. Needs the secret `GH_SYNC_TOKEN` |

Notes: pass `--no-registry` to `paperflow validate`, because the study may be mounted read-only and a write under `.paperflow/` would also trigger the watcher. A loader entry needs `rendered` (from `renderMarkdown`) and a `filePath` under `src/content/docs/`, or Starlight shows an empty page or fails to build the sidebar. Aside syntax (`:::note`) does not work in loader pages; use `note()` in `pages.ts`. The dev server reads the study again only when the study changes, not when these sources change: restart it after editing `src/study/` or `src/derive/`. A paper never changes the study and the viewer never changes a paper. A section ID (`PS-1`) is the ID of its node, unless two papers share one: then the nodes carry the slug of the paper. A page of a section is `papers/<slug>/<section id in lower case>`; the sidebar slug `papers` needs `papers/index` in every state. Starlight adds a top margin between blocks of a page, so `viewer.css` resets it inside `.pf-map`.

## Commands

```bash
pnpm install
pnpm run check            # Vite Plus: no semicolons, printWidth 200
pnpm run typecheck
pnpm test
pnpm run check:registry   # lockfile and tracked files must not name a private mirror
```
