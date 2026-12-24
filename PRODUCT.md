# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Two audiences, in this priority order (confirmed: when they conflict, the researcher wins):

1. **The researcher who drives the study** (primary). Opens the Viewer to see, at a glance, how far each step of the study has got and what to do next to move it forward.
2. **The reader of the study or report** (secondary). Wants to grasp what the whole project is about and how its parts relate, then go into the detail of one part when they choose to.

Both are people who work with or read a Paperflow study. The Viewer is a working tool for them, not a publication aimed at outside reviewers.

## Product Purpose
Paperflow Viewer attaches to a Paperflow study and shows it in a browser, so the study can be read without setting anything up. Its first job is orientation: give the researcher and the reader the whole picture of the study, its progress and the relations between its parts, before any detail.

Success means:
- A researcher can tell, per step, how far it has got and how to push it forward, without opening every page.
- A reader can understand the overall project from the home view and reach any detail they want.

## Positioning
The Viewer is the progress-and-relations map of a Paperflow study, built on the study's own records (sources, hypotheses, data, rules, products, verdicts, report). It never changes or judges what the study says, so what it shows can be traced back to the records.

## Operating Context
- Runs as a Docker container that mounts a study at `/study` and follows it while it changes (`serve`), or writes a static snapshot (`build`).
- Reads the study through the Paperflow CLI (`--json`) and a few plain files; never writes to the study.
- Today (current state, not the target): an Astro + Starlight docs site with one menu entry per research stage (Overview, Sources, Hypotheses, Data, Rules, Products, Verdicts, Report). The Overview has a lineage graph (SVG, hover/focus highlights what a node depends on and what depends on it, select opens its page) and a table of the stage of each hypothesis with its next skill and the reason.
- Team and Schedule pages show who is assigned each stage, the planned and recorded dates, and a timeline. The Viewer alone marks a stage `overdue` or `late`, comparing the plan's dates with the day it renders; the CLI's output does not depend on the day.
- Papers (`paperflow paper ...`) and posters (`paperflow poster ...`) that draw on the study are shown too, as a block of their own beside the map and groups of pages in the menu: they are documents that rest on the study, not stages of it.
- Used on a desktop browser with a wide screen (confirmed). Tablet and phone only need to stay usable.

## Capabilities and Constraints
Confirmed direction from the brief:
- The home page is a large two-dimensional node graph whose nodes the user can drag. The connections between nodes and the interactivity of the nodes matter most.
- Clicking a node opens that node's detail (its report or page) in a new browser tab.
- Each node makes its progress visible and tells the researcher how to advance it. The state shown includes the recorded stage and next step, and also blockers and gaps (for example validation issues, stale products, unverified sources), all read from the study's records.
- The product's emphasis is human-computer interaction, as a working tool.

Fixed constraints (from `AGENTS.md`):
- The Viewer must not change what the study says: it arranges what the records say and never computes a product or judges a verdict. A drawing shows recorded values as they are; one test of a rule may be read against its product for display, but tests are never combined into a verdict.
- Graphs, charts, gauges and popovers are drawn in the Viewer and never written back to the study.
- A missing, empty or broken study is a state the site must show, not a crash. The container may start before a study is attached.
- Changes to a command's output belong in `paperflow-org/paperflow`, not here.

Terminology: study, source, hypothesis, dataset, rule, product, verdict, report section, paper, paper section, snapshot, review comment; hypothesis stage (rule, data, products, verdict, report, done), "next skill".

Undecided:
- Whether the draggable graph replaces the Starlight Overview page or sits beside it, and how it relates to the docs menu.
- Whether dragged node positions are remembered between visits, and where (the Viewer must not write to the study).
- The exact set of per-node blocker and gap signals; they are limited to what the Paperflow records and CLI can report.

## Brand Commitments
Name: Paperflow Viewer, part of the Paperflow family. Voice (confirmed): a practical tool for researchers and readers. It is deliberately not styled as a solemn scientific publication.

## Evidence on Hand
- Studies to attach: `repos/paperflow-demo` (demo) and `repos/research-asr-compressed-audio`.
- Current behavior and pages are described in `README.md` and `AGENTS.md`.
- No user testimonials, usage data or research on the audience exist in the repository. Do not invent any.

## Product Principles
1. **Orientation before detail.** The home view shows the whole study, its progress and its relations first; detail is one click away.
2. **Progress and next action at each node.** Every part of the study makes visible how far it has got, what blocks it, and how to push it forward.
3. **Show the records, judge nothing.** State and next steps come from what the study records; the Viewer never computes a verdict or invents a recommendation.
4. **Interaction is the product.** Dragging, highlighting connections and opening a node in a new tab are core, not decoration.
5. **Researcher first, reader welcome.** Where the two audiences' needs conflict, serve the researcher; keep the reader's route from overview to detail intact.

## Accessibility & Inclusion
No requirement or standard was stated. The existing graph supports keyboard focus as well as hover, and a future node graph should keep keyboard and non-pointer access to every node; this is a recommendation, not a confirmed requirement.
