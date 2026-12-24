---
name: Paperflow Viewer
description: The progress-and-relations map of a Paperflow study, drawn from its records and never judging them.
colors:
  canvas-dark: "hsl(224, 10%, 10%)"
  panel-dark: "hsl(224, 14%, 16%)"
  text-dark: "hsl(224, 6%, 77%)"
  canvas-light: "hsl(0, 0%, 100%)"
  panel-light: "hsl(224, 19%, 97%)"
  text-light: "hsl(224, 10%, 23%)"
  accent-dark: "oklch(0.7 0.12 212)"
  accent-light: "oklch(0.5 0.11 222)"
  lineage-dark: "oklch(0.84 0.12 210)"
  lineage-light: "oklch(0.52 0.11 222)"
  brand-indigo: "oklch(0.24 0.08 282)"
  supported: "oklch(0.74 0.14 150)"
  refuted: "oklch(0.74 0.14 25)"
  mixed: "oklch(0.74 0.14 310)"
  not-supported: "oklch(0.74 0.14 55)"
  inconclusive: "oklch(0.74 0.14 95)"
typography:
  far-id:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "16px"
    fontWeight: 800
  far-title:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "15px"
    fontWeight: 650
  card-title:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "12px"
    fontWeight: 600
  card-info:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "11px"
    fontWeight: 400
  panel-body:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.45
  page-title:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "clamp(1.7rem, 1.1rem + 1.1vw, 2.35rem)"
    fontWeight: 650
    lineHeight: 1.15
    letterSpacing: "-0.02em"
rounded:
  card: "10px"
  panel: "12px"
  control: "8px"
  pill: "999px"
spacing:
  card-pad: "12px"
  column-gap: "60px"
  row-gap: "16px"
  panel-gap: "0.55rem"
components:
  card-hypothesis:
    rounded: "{rounded.card}"
    padding: "12px"
    height: "142px"
    width: "248px"
  card-record:
    rounded: "{rounded.card}"
    padding: "12px"
    height: "88px"
  gap-pill:
    rounded: "{rounded.pill}"
    height: "17px"
  filter-chip:
    rounded: "{rounded.pill}"
    height: "2rem"
    padding: "0 0.75rem"
  find-box:
    rounded: "{rounded.control}"
    height: "2.25rem"
    backgroundColor: "{colors.canvas-dark}"
  map-panel:
    rounded: "{rounded.panel}"
    backgroundColor: "{colors.panel-dark}"
---

# Design System: Paperflow Viewer

## Overview

**Creative North Star: "The Working Chart Table"**

The map is a chart table: a large flat surface where the whole study lies in view, courses are plotted as lines, and each card is a marker you can pick up, pin, or follow. It is a tool used with a pencil in hand, not a page to be admired, which is why the Viewer is deliberately not styled as a solemn scientific publication. (The name and wording are proposed from `PRODUCT.md` and the choices made while building; they are not yet confirmed by the owner.)

The system is Starlight's own neutral palette and system font, with one added layer: verdict hues in OKLCH, a lightness ladder per theme, and semantic zoom so a card says only what is readable at the current scale. Color means a recorded fact (a verdict, a gap, a lineage); it is never decoration. Motion shows cause: lines run from what a card reads to what reads it, a ring marks where the view went.

**Key Characteristics:**
- Flat surfaces, borders for structure, one shadow only for a card held in the hand.
- Verdict hue on the card, theme hue of the hypothesis on its border, gap tone on the border over it, accent only for selection and lineage.
- Three levels of detail on every card (far, middle, close), crossfaded.
- Everything on the map is real text and a real link, so keyboard and screen readers reach every card.
- Desktop first on a wide screen; tablet and phone stay usable.

## Colors

A neutral blue-gray ground from Starlight, with a verdict palette that shares one lightness ladder so every hue reads alike.

### Primary
- **Lineage Cyan** (`oklch(0.84 0.12 210)` dark, `oklch(0.52 0.11 222)` light): the ring of a matched or pinned card, the lit lineage lines, the current stage segment, the viewport box on the minimap. Starlight's accent is set to the same cyan (`src/styles/docs.css`: low, accent and high are `oklch(0.3 0.06 222)`, `oklch(0.7 0.12 212)`, `oklch(0.86 0.1 210)` dark and `oklch(0.94 0.04 210)`, `oklch(0.5 0.11 222)`, `oklch(0.35 0.08 228)` light), so links, focus rings, pressed chips and the current page in the sidebar are one color with the lineage. The lineage line is 11.4:1 on the dark canvas and 5.2:1 on the light one.
- **Brand pair.** Signal cyan is the Paperflow brand accent, chosen by the owner on 2026-12-22 together with night indigo (`oklch(0.24 0.08 282)`, the ground of the icon `public/favicon.svg`); the docs site uses the same pair. The cyan sits at hue 210 to 228, at least 60 degrees from every verdict hue (150, 25, 310, 55, 95) and from the amber of a gap, so a ring or a lit line is never read as a verdict. Night indigo appears only in the icon; the Viewer's ground stays Starlight's neutral so the verdict tints read as measured.

### Verdict hues
One hue per recorded verdict, applied through the same four steps (card tint, line, ink, muted ink):
- **Supported** hue 150, **Refuted** hue 25, **Mixed** hue 310, **Not supported** hue 55, **Inconclusive** hue 95. Untested has no tint and keeps the plain card.
- Dark theme: tint `oklch(0.30 0.055 H)`, line `oklch(0.74 0.14 H)`, ink `oklch(0.96 0.015 H)`, muted ink `oklch(0.83 0.045 H)`.
- Light theme: tint `oklch(0.955 0.04 H)`, line `oklch(0.50 0.15 H)`, ink `oklch(0.22 0.03 H)`, muted ink `oklch(0.38 0.05 H)`.
- Computed contrast of ink on tint is at least 11.9:1 and muted ink at least 8.0:1; a line against the canvas is at least 5.5:1.

### Theme hue
Each hypothesis card has a border in its own hue, `oklch(line-l line-c H)` on the same ladder as the verdict line, where H (0 to 359) is a hash of the hypothesis ID (`src/derive/theme.ts`). It depends only on the ID, so it never changes with the title, the verdict or the study. A gap still takes the border over it.

### Kind hues
Each kind of record has a hue for its dot and the chip of its ID, never for a fill: source 200, hypothesis 290, question 255, dataset 170, rule 340, product 130, report section and paper 225. The dot sits before every entity link, every link of the sidebar to a record and every count of the overview's index; the chip is the ID in the title of a record page, on the ladder above (line border, tint at 70% chroma, ink).

### Neutral
- **Canvas** (`hsl(224, 10%, 10%)` dark, `#fff` light), **Panel** (`hsl(224, 14%, 16%)` dark, `hsl(224, 19%, 97%)` light) and the Starlight gray ramp carry the map ground, floating panels, borders and plain cards. Text is `hsl(224, 6%, 77%)` dark and `hsl(224, 10%, 23%)` light.

### Named Rules
**The Fact Rule.** A color appears only because the records say something: a verdict, a gap, a stale product, a lineage. Nothing is tinted for taste.
**The Border Speaks Rule.** A gap takes the card's border (amber for a warning or a stale product, red for an error or a hash mismatch), so it is visible at every zoom level; the verdict keeps the fill.

## Typography

**Font:** the system UI stack that Starlight uses (`-apple-system, Segoe UI, Roboto, …`). No webfont is loaded; the map and the docs pages share it.

### Hierarchy
- **Far id / far title** (800 at 16px / 650 at 15px): the only text on a card when the whole study is in view.
- **Card title** (600, 12px, two lines, three when the card has no info line): the name of a record.
- **Card info** (400, 11px, muted ink): kind and status, stage, counts, and, close up, the first gap or a question's approach.
- **Panel body** (0.875rem, line height 1.45): the inspector, the stage list, the gap list; tabular numerals on counts.

Sizes inside the map are in SVG pixels and scale with zoom, which is why the far level uses larger type instead of shrinking the middle one.

## Layout

The map has three views, switched by a segmented control in the top bar and sharing one selection and one search. **Whole map** shows every card; **Focus** shows only the lineage of the selection (or the paths between two selected cards), laid out again; **Matrix** is a table of records against hypotheses, report sections, paper sections and posters. A view is chosen by size, not by taste: full cards when they read at 0.85 scale or more, else compact ones (184 x 42, a hypothesis 184 x 82, column gap 44px, row gap 8px), up to 1.6 scale. A long column is split only when that enlarges the cards by more than 3%.

The full map is six fixed columns, left to right: sources (184px), hypotheses (248px), questions (232px), data (204px), products (184px), report (244px), plus, only when the study records innovations, innovations (204px) between sources and hypotheses, with 60px between columns and 16px between rows, each column centred on the tallest. Cards are 88px tall, hypothesis cards 142px, with 12px inner padding. Inside a column, a card derived from another (data) stands under it, 22px in for each step (four at most) with its right side kept on the column edge, joined by an elbow with a 5px corner; a second source of the same card is joined round the left side of the column.

Floating panels sit over the canvas: the title, status, view switch and find bar top left, the inspector and stage list on the right (23rem, 19rem below 1600px), zoom controls bottom right, the selection bottom left, the minimap above it (184 by 112px) only while part of the view is off screen. The view fits the free area between them. Below 760px the panels stack under the map and the minimap is hidden.

### Reading pages
The pages other than the map are read, not scanned: the text column is 64rem from 72rem of viewport (80rem from 100rem) beside a 14rem contents panel, running text stops at 75ch, and tables are set a step smaller (0.875rem) so long cells take fewer lines. Two sections sit side by side once the page panel is 52rem wide.

## Elevation & Depth

Flat. Structure comes from 1px borders and tonal layering of canvas, panel and plain card.

**Shadow Vocabulary:** one: `drop-shadow(0 6px 10px oklch(0 0 0 / 0.3))`, on the card currently held in a drag. The find results list uses Starlight's `--sl-shadow-md`.

**The One Lift Rule.** Only a card in the hand is lifted. Hover and selection change the border, never the elevation.

## Shapes

Cards 10px, floating panels 12px, controls 8px, chips and gap pills fully round. Borders are 1.5px on cards, 2.2px when a gap takes the border, 3 to 3.5px for hover, focus and pinned. A stale product's border is dashed (`6 4`); a dashed line between a question and a product means the product answers it (drawn only when no data leads there).

## Components

### Cards
A white-in-light, panel-in-dark rectangle; a hypothesis card is tinted by verdict and carries a solid verdict chip, a seven-segment stage track (eight when the hypothesis has the innovation step) (done solid, current in lineage cyan, ahead outlined), the stage, the next skill and the counts of questions, data and products below it. Other cards carry id, title, a one-line info and a gap pill. States: hover and focus thicken the border, pinned and matched are ringed in lineage cyan, non-matches fade to 0.16, outside the lit lineage 0.18.

### The paper block
A paper is a document that draws on the study, so it is not a seventh column of the lineage. It stands in a frame (dashed border, a `PAPER` label in the style of a column label) to the right of the report, set apart by a gap twice the width of a column gap. Its cards are drawn like a document: square corners (6px), a bar of the lineage cyan on the left, no verdict, no stage track; the card of the paper is 232 x 118 and each section is 232 x 58, stacked tight and in reading order. Lines from a section to the objects it takes, answers and uses are dotted and visible only while a card on either end is lit.

### The poster block
A poster stands in a frame of its own (`POSTER` label) under the papers, in the same block beside the lineage. It is one card, drawn like the card of a paper: title, number of panels, snapshot, event. Lines from the hypotheses, products and sources it shows or cites are dotted and visible only while a card on either end is lit; as everywhere, a line that a longer path covers is left out, and the card names every reference.

### Find
A 2.25rem box with a magnifier icon, the `F` key hint, a live count and a clear button; below it filter chips (has gaps, stale, in progress; pressed uses the accent). The results list shows id, title and kind, and a second line with the reason when the id or title does not show it; matched words are underlined in lineage cyan. Keyboard: ArrowUp/Down to move, Enter to pick, Escape to close, then clear.

### Lineage lines
Gray by default. For the card under the pointer or selected, the lines that touch it are lineage cyan, 2.6px, and run in the direction of the data; the rest of its lineage is a still cyan trail at 40%, and cards further than one line away step back to 60%. A paper or poster line shows only where it touches the card. Dashed lines join a question to the product that answers it when no data leads there. Only direct steps are drawn: a line that a longer path already covers is left out.

### Matrix
A panel table with a sticky head and first column. A filled square is one line of the map, an outlined one a way through other records: the shape says it, not only the colour. A hypothesis heading takes its verdict tint. The row and column under the pointer are shaded, the selected ones take the accent ground.

### Change of view
Cards glide from where they were to where they go (520ms exponential ease-out, 26ms later for each column to the right); column names and frames step out and return. Instant under reduced motion.

### Inspector
Kind and id, title, verdict and stage badges, downstream counts, next skill and reason, gaps, and buttons to the cards it comes from and feeds into. Changing the card fades the panel in over 220ms.

### Minimap
A 12px-radius panel with one rectangle per card, in verdict or gap color, and the viewport as a tinted box in lineage cyan. Click or drag moves the view.

### Record head
Every record page opens with the card of the record, close up (`recordHead` in `src/study/pages.ts`): the kind with its dot and the badges, for a hypothesis the seven-segment stage track and the next skill, the gaps the map shows for it, and a grid of facts (who, when, what it is part of). The rules of the cards hold: the verdict tints the fill at 72% of the tint step, a hypothesis keeps its theme hue on the border, and a gap takes the border at 2px.

### Tests of a decision rule
One row per test in the group the rule names (`Supported if all of`, `Refuted if any of`, then any other test): ID, the question and where it reads, the gauge, and the observed value with its state. A met test is tinted 7% lineage cyan; the group head lists the chips but never counts them, because combining tests would be a verdict.

### Caveats
A product's limits are one box: the warnings first, marked amber, then the other limits in two columns. Nothing is folded away. The box takes the amber border and a 35% amber tint only when it holds a warning.

### Theme switch
Three round buttons (auto, light, dark) in a pill, the pressed one lifted to the canvas color with a 1px ring. The new theme grows as a circle from the button over 420ms (a view transition); without view transitions or with reduced motion it changes at once. It keeps Starlight's storage key, so the choice survives Starlight updates.

### Page to page
A cross-document view transition: the header and sidebar stay, the old page fades out in 120ms and the new one rises 12px and fades in over 300ms; the contents panel follows 40ms later. Off under reduced motion.

## Do's and Don'ts

### Do:
- **Do** keep every card a real link with real text, and give every pointer action a keyboard route (arrows to walk, Space to pin, Enter to open, F to find).
- **Do** let a gap take the border and the verdict take the fill, in the OKLCH ladder above.
- **Do** use exponential ease-out (`cubic-bezier(0.16, 1, 0.3, 1)`), 150 to 220ms for state changes, and one longer arrival (600ms, staggered by column) when the map opens; 300ms for a new page and 420ms for the theme reveal.
- **Do** turn all motion off under `prefers-reduced-motion`.
- **Do** show recorded values as they are, and say where a value comes from.

### Don't:
- **Don't** compute a verdict, combine rule tests, or invent a recommendation; the Viewer arranges the records and judges nothing.
- **Don't** add a decorative color, gradient text, glass or a side stripe on a card; a full border or a tint says it.
- **Don't** put a second shadow or a glow on hover or selection.
- **Don't** replace SVG cards with canvas or WebGL; real text and links are part of the product.
- **Don't** take `/` or `Ctrl+K` on the map; Starlight's site search owns them.
- **Don't** write to the study or keep map state anywhere but this browser's local storage.
