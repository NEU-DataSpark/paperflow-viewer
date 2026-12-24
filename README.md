# Paperflow Viewer

Paperflow Viewer is a Docker container that attaches to a [Paperflow](https://github.com/paperflow-org/paperflow) study and shows it as a documentation site, so the study can be read in a browser without setting anything up. It is built with [Astro](https://astro.build) and [Starlight](https://starlight.astro.build).

The site follows the study. While it runs, it watches the attached folder with the Vite file watcher, reads the study again after a change, and the open page reloads. A hypothesis, dataset or product that is added, edited or removed shows up in the menu and on its page without a restart. The viewer arranges what the study records and judges nothing; every number comes from a product, and each page says where its content was read from.

## Pages

The home page is the map. The left menu has three groups: **Progress** (Map, Overview, Team, Schedule), **Records** (Sources to Verdicts) and **Outputs** (All outputs, Report, Presentation, Papers, Posters). The header of every page links the key documents: the paper's typeset PDF (or its full text when there is none), the poster sheet, the report, the presentation and the outputs page; with several papers or posters the link leads to their table there. Between 50rem and 72rem wide only the link to the outputs page stays in the header.

| Menu | What it shows |
| --- | --- |
| Map (home) | The whole study as a graph you can drag: where each hypothesis stands, the questions it is split into, what is missing, how the parts depend on each other. Three views: the whole map, a focus on a selection, and a matrix of correspondences. Click a node to open its page in a new tab |
| Overview | Title and purpose, validation and hash status, the stage of each hypothesis with its assignee and due date, recorded verdicts, issues |
| Team | The members of the team (from `TEAM.yaml`): the period each was in it, the stages assigned to them and the stages they finished, linked to their hypotheses |
| Schedule | Per hypothesis, the six stages with the planned start and due date, the assignee, when it started and was finished and by whom, and a badge `overdue`, `late` or `on time`; above them a timeline of the planned and recorded work with a line for today. See [Team and schedule](#team-and-schedule) |
| Sources | One page per source: type, verification, stored copy, the hypotheses it is the basis of |
| Innovations | One page per innovation: what is new, whether a member judged it done, the prior work it goes beyond and the searches behind it |
| Hypotheses | One page per hypothesis: statement, prediction, verdict, what is new (or the recorded waiver), its questions, decision rule with each test (and the question it answers) drawn against the data now in its product, basis with quotes, links, changes |
| Questions | A table of every question (what it asks, its approach, the data it needs, the products that answer it) and one page per question |
| Data | One page per dataset: the questions that need it, what it is derived from, method, parameters, manifest, tables with a preview |
| Rules | One page per rule: definitions, parameters, the products that use it |
| Products | One page per product: status, the questions it answers (and a note when it joins several), limits, the charts the product declares (or default charts of its table), a sortable data table with an in-browser hash check, lineage, columns |
| Verdicts | Every recorded verdict with who judged it and the decision rule. A verdict that cites a retired product is marked `judge again`, and the retired evidence is marked `retired` |
| All outputs | Every document a reader takes away, with its state: the report, the presentation, each paper (full text, typeset PDF or why there is none, snapshot, pending reviews) and each poster (the sheet, snapshot, draft or not) |
| Report | The report sections, with numbers read from the product cells and a table that lists each of them |
| Presentation | The last stage of the research cycle: the study introduced on one page, built from its records alone. The purpose and counts, the findings (each hypothesis with its recorded verdict, and each answer of the report with its numbers read from the product cells), every hypothesis, question, dataset, product, rule, source and report section, and what still stands before it is presented (validation, hashes, stale products, verdicts, report). It covers what `paperflow readme` writes to `README.md`, which the CLI still does |
| Papers | One group per paper that draws on the study: an overview (claim, the typeset PDF to read or download, studies, sections, scope, issues, snapshots), the full text on one page, ready to print, one page per section, the review comments (each with the revision item that answers it and the version it settled in), the history (each snapshot with its Git tag, the comments on it and the revision items between versions, an `internal` item marked as such) and the materials. See [Papers](#papers) |
| Posters | One page per poster that draws on the study, with its state, its panels and its issues, and a link to the sheet itself, ready to print. See [Posters](#posters) |

The study is read with the Paperflow CLI (`ls`, `get`, `status`, `validate`, `verify`, `schedule`, all with `--json`) and a few plain files (`STUDY.yaml`, the report text, product tables). The viewer never writes to the study.

## Team and schedule

The team is read from `TEAM.yaml` in the study, or from the shared file that `STUDY.yaml` names with `team:`; the plan of the stages (who does each stage, and the planned and started dates) is `PLAN.yaml`. Both are read through `paperflow schedule --json`. An older Paperflow CLI without that command leaves the two pages with a note, and the rest of the site shows as before.

- **Overdue and late are judged here, not by the CLI.** The CLI's output does not depend on the day it runs, so the viewer compares the dates with today's local date when it renders: a stage is `overdue` when it is not finished and its due date is before today, `late` when it was finished after its due date, and `on time` when it was finished by it. A stage without a due date has no badge. While the site is served (`serve` mode), the pages are read again when the day changes, so a badge appears at midnight without a change to the study; a `build` snapshot is as of the day it was built.
- **The timeline.** One row per stage that has a person or a date: a bar for the planned period, a bar for the recorded work (open work runs to today), a mark where the stage was finished (green on time, orange late), and a dashed line for today. It is drawn by `src/derive/schedule.ts` in plain SVG, from the same records and the same day, so the same study always gives the same drawing.

## Papers

A paper is a document that draws on one or more studies (`paperflow paper ...`). It has its own root (`PAPER.yaml`), its own text and its own review comments, and it never writes to a study. So the viewer shows it as a part of its own, beside the study and not as another step of it.

- **Where papers are found.** In `papers/` of the attached study (each folder with a `PAPER.yaml`), and in every folder listed in `PAPER_DIRS` (a paper root, or a folder of paper roots; separate several with `:`). A paper that sits outside the study needs its own mount, for example `-v /path/to/paper:/papers/main:ro -e PAPER_DIRS=/papers`. A paper that cannot be read is listed on the Papers page with the reason, and the study still shows.
- **On the map.** The papers stand in a framed block to the right of the report. Each paper has a card (title, how many sections are written, snapshot, venue) and, below it, one card for each section in reading order, like the outline of a document. A card carries gaps like any other: a section that is not written or changed since the snapshot, pending review comments, the issues of `paperflow paper validate`. The lines from a section to what it takes (a report section), answers (hypotheses) and uses (products, sources) are drawn only while a card on either end is lit, so a paper does not cross the whole map: hover a hypothesis to see where the paper uses it, hover a section to see everything it rests on.
- **The pages.** `papers/` lists every paper. `papers/<paper>/` is the overview, with one page per section (its text, with numbers read from the product cells and citations linked to the sources, as in the report, plus the hypotheses it answers with their recorded verdicts), the review comments (each with the revision item that answers it and the version it settled in), the history (each snapshot with its Git tag, the comments on it and the revision items between versions, an `internal` item marked as such) and the materials. A reference in a paper is `alias:ID`, where the alias is the one `PAPER.yaml` gives the study: the references to the attached study become links, and the references to a study that is not attached stay plain text.
- **The full text.** `papers/<paper>/read/` is the whole paper on one page: every section in the order of the outline, numbered by its place in it, with numbers read from the product cells, citations numbered in the order they first appear (`[1]`) and a list of references at the end. A section that takes a report section shows it with its charts and tables; a section with its own text shows the products it places (`blocks` in `outline.yaml`) after its text. A note says when the page is a working copy (errors, sections not written or changed since the snapshot). The button "Print or save as PDF" opens the browser's print dialog; the print style drops the site's header, menus and notes and sets the text in a serif. This is the quick way to read or share a draft; for a submission, typeset it (below).
- **The PDF.** The overview of a paper shows its typeset PDF in the page, with a link to download it, and the full text page has the same download. The viewer makes it as `typeset` does, with the default style and no authors (see [Typeset a paper](#typeset-a-paper)), when it reads the study, into a temporary folder; nothing is written into the study or the paper. A paper gets a PDF only when `paperflow paper export` accepts it (no errors, nothing pending, exactly its latest snapshot). Otherwise, or without Typst, the overview says why. A static `build` includes it as `papers/<paper>/paper.pdf`.
- **What it reads.** `paperflow paper status` and `paper validate` (both with `--json`) and the plain files of the paper (`outline.yaml`, `scope.yaml`, `materials.yaml`, `text.md`, `reviews/`, `snapshots/`). The history page (snapshots, their Git tags, the comments on each and the revision items that answered them) comes from the `history` field of `paper status`.

## Posters

A poster (`paperflow poster`) is one sheet for a talk or a booth that shows a chosen part of one or more studies.

- **Where posters are found.** In `posters/` of the attached study (each folder with a `POSTER.yaml`), and in every folder listed in `POSTER_DIRS`, in the same way as `PAPER_DIRS` for papers. A poster that cannot be read is listed on the Posters page with the reason.
- **The sheet.** `posters/<poster>/sheet/` is the poster alone, at the size `POSTER.yaml` records (36 × 24 in when it records none): a header, the panels as numbered columns (two to a line on an upright sheet) and a footer with the cited sources. Numbers come from the product cells, verdicts from the study and charts from the products. Text written in the poster is shown as text, not run as HTML.
- **Print it.** Use the browser's print dialog on the sheet and save as PDF, with no margins and background graphics on. The size of the page is set by the sheet.
- **The whole sheet is used.** A chart takes the height its panel has left and the type is enlarged until the fullest panel is full, never made smaller. A block with `as: chart` is drawn from the product's chart declaration, so its labels fit a poster; `as: image` shows the drawn file. On screen, a panel with room left says how much.
- **What to check first.** A panel whose content is too tall or too wide is framed and says by how much; shorten it, because a printer cuts it the same way. A table with many columns rarely fits one column of a poster: show a chart, a few numbers, or a smaller table product. A sheet that has errors, draws on a product that is not ok, or differs from its last snapshot carries a "Draft" label.

## Typeset a paper

`src/typeset/` is a typesetting tool for the export index of `paperflow paper export`: Paperflow records and checks and never typesets, so the layout lives here. It reads the index and the files it names, and writes into an output folder:

- `paper.typ`: the paper in [Typst](https://typst.app), with the sections in outline order, every `{{cell:...}}` replaced by its value in the column's `format` (the text writes the unit after the marker, so it is not repeated) and every `{{cite:...}}` by a Typst citation. A top-level section of kind `abstract` is set under the title block, without a number. A section that takes a report section gets its opening, its text and its products, and a section with its own text gets the products it places (`content.blocks` of the export index) after its text: a table as a table, with each column's unit in its header and smaller text when it has many columns, and a chart or image as the drawn chart output of the product (copied into `figures/`). A placement that names a chart takes the output file named after it (`<chart-id>.svg` or `.png`). A product that declares charts but has no drawn output stands in with its table, and the notes say so (draw it with matplotlib and record it as a chart output of the product). An appendix lists the verdicts, the data tables the body has not shown, the datasets and the rules.
- `references.bib`: BibTeX from the CSL of each cited source, keyed by `alias:ID`. The citation style is Typst's (`ieee` by default, or `--style apa`, `chicago-author-date`, or a `.csl` file).
- `notes.md`: what could not be typeset as written (a cell with no value, a marker that cannot be read, a source never cited, math or an image in the text).
- `paper.pdf`, when Typst is installed (`TYPST_BIN`, default `typst`).

```bash
node src/typeset/main.ts ../paperflow-demo/papers/associativity --out out --author "Ada Lovelace"   # or: pnpm run typeset -- <paper> --out <dir>
docker run --rm -v /path/to/study:/study:ro -v "$PWD/out:/output" paperflow-viewer typeset papers/associativity
```

The paper must pass `paperflow paper export`: no errors, nothing pending, exactly its latest snapshot. `--index <file>` reads a saved index instead. It writes only into `--out`; the paper and the study are read only. Markdown is converted for the subset Paperflow texts use (paragraphs, headings, lists, quotes, code, pipe tables, emphasis, links); everything else is printed as text. Typst's built-in fonts have no CJK glyphs: for such a paper, point `TYPST_FONT_PATHS` at a folder of fonts. The image carries Typst 0.15.1 (about 50 MB).

## What the viewer draws itself

The study keeps only records: sources, hypotheses, questions, data, products, the report. Everything below is drawn by the viewer from those records and kept in the site, never in the study.

- **The map.** (A study that records innovations has a column for them between the sources and the hypotheses, and its stage tracks start with the innovation step.) Sources, hypotheses (coloured by recorded verdict), questions, data, products and report sections as one graph on a canvas, with the papers that draw on the study in a framed block of their own on the right. A hypothesis leads to its questions, a question to the data it needs, data to the data derived from it (which stands under it, one step in, like an outline) and to the products built from it; a dashed line joins a question to a product that answers it when no data leads from the one to the other. Only direct steps are drawn: a line that a longer path already covers is left out (the cards and record pages still name every reference). Drag a node to move it, drag the background to pan, scroll to zoom. Hover or focus a node to light up everything it depends on and everything that depends on it and to see where it stands: the lines that touch it are strong, the rest of its lineage is faint. Click it, or press Enter, to open its page in a new tab; Shift-click or Space selects it (several cards if you like), and the selection is listed along the bottom. When full cards would be too small to read, the whole map uses compact cards (ID and title; a hypothesis keeps its verdict, stage track and next skill), and a long column goes on beside itself when that makes them larger. Full cards show more as you zoom in, and a hypothesis counts its questions, data and products. On a phone the map opens on a readable corner; "Fit all" shows everything. Press F to find: the search reads ids, titles, verdicts, next skills and gaps, lists the matches with the reason each one matched, and fades what does not match; the filters (has gaps, stale, in progress) narrow it, Enter brings all matches into view, and "Focus on these" takes them as the selection. The arrow keys walk from a focused card along its lines (right to what reads it, left to what it reads, up and down in the column). A minimap in the corner shows the whole study and the part in view. Each hypothesis shows a stage track (questions, rule, data, products, verdict, report, done) with its next skill, as `paperflow status` reports them; any object with a validation issue, a stale or unfinished product or a hash mismatch carries a gap label. The panel beside the map lists the same by stage. Moved nodes are remembered in this browser only (local storage, per study and arrangement, so a much different window size starts fresh), and "Reset layout" glides them back; the study is never written to.
- **Focus and matrix.** *Focus* shows only what the selected cards read from and what reads them, laid out again and as large as the window allows; with two selected cards of which one leads to the other, it shows just the paths between them. *Matrix* lists sources, questions, data and products against the hypotheses, report sections, paper sections and posters: a filled square is one line of the map, an outlined square a way through other records; picking a square shows the path. The search and the selection carry from one view to another, and the tab remembers them.
- **The schedule.** The timeline of the planned and recorded work of each stage, and the badges that compare its dates with today (see [Team and schedule](#team-and-schedule)).
- **Numbers and citations in the report.** Hover or focus a number to see the recorded value, its row and column, its product and status, and the `paperflow trace` command. A citation shows what the study records about the source.
- **Decision rules.** Each test of a frozen rule is drawn as a number line with the observed value and the threshold. Each test is read alone; the viewer does not combine tests into a verdict, and the verdict shown is the recorded one.
- **Products.** The charts a product declares in `charts` (line, scatter, bar, dumbbell, bubble, with recorded intervals and reference lines) are drawn with Chart.js; a table that declares none gets default charts (lines over an ordered key, bars over names), marked as defaults. A report block `{as: chart, chart: <id>}` shows one declared chart. The table sorts by column. The page carries the data file, and the browser hashes it and compares with the recorded `sha256` (it needs https or localhost).

## Use

The image is published to GitHub Container Registry as `ghcr.io/paperflow-org/paperflow-viewer` (`edge` follows `main`, version tags `vX.Y.Z` give `X.Y.Z`, `X.Y` and `latest`).

```bash
# Serve the site on http://localhost:8080 and follow changes in the study
docker run --rm -p 8080:8080 -v /path/to/study:/study:ro ghcr.io/paperflow-org/paperflow-viewer:edge
```

With the Paperflow CLI installed, `paperflow viewer [study-dir]` does the same in a throwaway Docker or Podman container: it pulls the image when it is missing, refreshes it when the last pull is more than a day old, and deletes the container (not the image) when you stop it. `paperflow viewer update`, `remove` and `status` manage the image. When the study names a shared team file (`team:` in `STUDY.yaml`), `paperflow viewer` also mounts that file read-only, at the path the CLI resolves from `/study` (for example `/team/TEAM.yaml`), so the Team and Schedule pages can read it. A plain `docker run` must mount it the same way, for example `-v /path/to/team:/team:ro`.

To build the image yourself:

```bash
docker build -t paperflow-viewer .

docker run --rm -p 8080:8080 -v /path/to/study:/study:ro paperflow-viewer

# Only write a static snapshot (for GitHub Pages or any web server), then exit. A snapshot does not follow the study.
docker run --rm -v /path/to/study:/study:ro -v "$PWD/site:/output" paperflow-viewer build
```

The folder mounted at `/study` is the root of the study (it has `STUDY.yaml`). The container may start before a study is attached: the site then says so and fills in when the study appears. Modes: `serve` (default), `build`, and `typeset <paper>` (see [Typeset a paper](#typeset-a-paper)); any other command is run as given.

The image builds the Paperflow CLI from its repository rather than from npm, so it can follow a commit that is not released yet. Pin it for a reproducible image: `docker build --build-arg PAPERFLOW_REF=<tag-or-commit> -t paperflow-viewer .`.

To try local changes before they are pushed, build the image from the local checkouts and install it on this machine:

```bash
scripts/install-local.sh                      # or: pnpm run install:local
PAPERFLOW_VIEWER_IMAGE=paperflow-viewer:local paperflow viewer /path/to/study --no-update
```

The script takes the viewer from this working tree and the Paperflow CLI from a Paperflow checkout next to it (`../paperflow`), uncommitted changes included, and builds the CLI inside the image as the published image does. It tags the result `paperflow-viewer:local` in the store of the first working container program (Docker, then Podman, as `paperflow viewer` picks them). `--paperflow <dir>`, `--tag <image>` and `--runtime docker|podman` change that. It uses its own tag, never the published one, so `paperflow viewer` cannot replace it with a pull; `--no-update` stops that command from trying to pull it.

| Variable | Default | Meaning |
| --- | --- | --- |
| `STUDY_DIR` | `/study` | Root of the study |
| `PAPERFLOW_BIN` | `paperflow` | The Paperflow CLI. A `.mjs` file is run with Node |
| `OUT_DIR` | `/output` | Where `build` writes the site and `typeset` the paper |
| `PORT` | `8080` | Port of `serve` |
| `SITE_BASE` | `/` | Base path, for serving below a path |
| `PAPER_DIRS` | unset | Folders with papers besides `papers/` in the study, separated by `:`. Each is a paper root or holds paper roots. They are watched too |
| `POSTER_DIRS` | unset | Folders with posters besides `posters/` in the study, separated by `:`. Each is a poster root or holds poster roots. They are watched too |
| `TYPST_BIN` | `typst` | Typst, for `typeset` |
| `TYPST_FONT_PATHS` | unset | Extra font folders for Typst, separated by `:` |
| `WATCH_POLL` | unset | Set to `1` to poll for changes, when a network mount or a container volume does not report them |

## Develop

Needs Node 22.23.4 or later (the minimum of Astro; CI and the image use Node 24), pnpm and a built Paperflow CLI.

```bash
pnpm install
STUDY_DIR=../paperflow-demo PAPERFLOW_BIN=../paperflow/dist/cli.mjs pnpm run dev     # http://localhost:4321, follows the study
STUDY_DIR=../paperflow-demo PAPERFLOW_BIN=../paperflow/dist/cli.mjs pnpm run build   # snapshot in dist/
pnpm run check && pnpm run typecheck && pnpm test
pnpm run typeset -- ../paperflow-demo/papers/associativity --out out   # PAPERFLOW_BIN as above; TYPST_BIN for the PDF
```

The tests use a stand-in for the CLI, so they do not need Paperflow.

Which field marks an object retired and which fields hold a reference come from the Paperflow metamodel. `src/study/generated/metamodel-shared.ts` is a copy of the file Paperflow generates from it. `pnpm install` turns on a pre-commit hook that copies it again from `../paperflow` (or `PAPERFLOW_DIR`) when that checkout exists; `pnpm run sync:metamodel` does the same by hand.

## License

Apache License 2.0. See `LICENSE` and `NOTICE`.
