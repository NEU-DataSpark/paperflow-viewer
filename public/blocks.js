// Interaction for the blocks of a study page (see src/render/blocks.ts). No dependencies. It only changes how the recorded data is shown:
// it never changes a value, never writes to the study and keeps no state outside the page.
//
//   - Entities (`a.pf-ent`): a peek card with an excerpt of the page they link to (of the section, when the link names one), and the same ID lit up
//     wherever else it appears on this page.
//   - Grids (`.pf-grid`): a filter, a row count and a detail view of a row. Enter or a click opens the row, Escape closes it. A long table shows its
//     first rows and a button for the rest; the filter always searches every row. Columns of long text get room, columns of short values do not wrap.

const EASE = "cubic-bezier(0.16, 1, 0.3, 1)"
const KIND = { source: "Source", hypothesis: "Hypothesis", innovation: "Innovation", question: "Question", dataset: "Dataset", rule: "Rule", product: "Product", section: "Report section" }

// --- Peek card ------------------------------------------------------------------------------------------------------------------------------
let card
let current
let timer
let token = 0
const excerpts = new Map()

function peekCard() {
  if (card) return card
  card = document.createElement("div")
  card.className = "pf-peek"
  card.id = "pf-peek"
  card.setAttribute("role", "tooltip")
  card.hidden = true
  document.body.append(card)
  return card
}

const clip = (text, length) => (text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text)

const pages = new Map()

/** The parsed page at a path, fetched once. */
function pageAt(url) {
  const key = url.pathname
  if (!pages.has(key)) {
    pages.set(
      key,
      fetch(url)
        .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
        .then((html) => new DOMParser().parseFromString(html, "text/html")),
    )
    pages.get(key).catch(() => pages.delete(key))
  }
  return pages.get(key)
}

const flat = (node) => node?.textContent.replace(/\s+/g, " ").trim() ?? ""

/**
 * What the linked page says about itself: its title, the badges of its status line and verdict, and its first paragraph. Copied as it is.
 * A link to a section of a page (`report/#r-1`) reads that section instead: its heading, its badges and its first paragraph that is not an aside.
 */
async function excerptOf(href) {
  const url = new URL(href, location.href)
  const id = decodeURIComponent(url.hash.slice(1))
  const key = url.pathname + (id ? `#${id}` : "")
  url.hash = ""
  if (!excerpts.has(key)) {
    excerpts.set(
      key,
      pageAt(url).then((doc) => {
        const body = doc.querySelector(".sl-markdown-content")
        const target = id ? doc.getElementById(id) : null
        const section = target ? (target.closest(".pf-sec") ?? target) : null
        if (section) {
          const lede = [...section.querySelectorAll(":scope > p")].find((p) => !p.classList.contains("pf-aside") && flat(p) !== "")
          const badges = [...section.querySelectorAll(".pf-badge")].slice(0, 4).map(flat)
          return { title: flat(section.querySelector("h2, h3")) || flat(doc.querySelector("h1")) || key, badges: [...new Set(badges)], lede: clip(flat(lede), 220), path: key }
        }
        const lede = [...(body?.querySelectorAll(":scope > p") ?? [])].find((p) => !p.classList.contains("pf-status") && p.textContent.trim() !== "")
        const badges = [...(body?.querySelectorAll(".pf-status .pf-badge, .pf-head-top .pf-badge, [data-sec='verdict'] .pf-badge") ?? [])].slice(0, 4).map((b) => b.textContent.trim())
        return { title: doc.querySelector("h1")?.textContent.replace(/\s+/g, " ").trim() ?? key, badges: [...new Set(badges)], lede: clip(lede?.textContent.trim() ?? "", 220), path: key }
      }),
    )
    excerpts.get(key).catch(() => excerpts.delete(key))
  }
  return excerpts.get(key)
}

function place(anchor) {
  const box = peekCard()
  const r = anchor.getBoundingClientRect()
  const w = box.offsetWidth
  const h = box.offsetHeight
  const below = r.bottom + 8 + h <= innerHeight || r.top - 8 - h < 0
  box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`
  box.style.top = `${Math.max(8, below ? r.bottom + 8 : r.top - 8 - h)}px`
}

function fill(kind, children) {
  const box = peekCard()
  const label = document.createElement("div")
  label.className = "pf-peek-kind"
  label.textContent = KIND[kind] ?? "Record"
  box.replaceChildren(label, ...children)
}

async function showPeek(anchor) {
  current = anchor
  const mine = ++token
  const box = peekCard()
  anchor.setAttribute("aria-describedby", "pf-peek")
  fill(anchor.dataset.kind, [
    Object.assign(document.createElement("div"), { className: "pf-peek-wait" }),
    Object.assign(document.createElement("div"), { className: "pf-peek-wait" }),
    Object.assign(document.createElement("div"), { className: "pf-peek-wait" }),
  ])
  box.hidden = false
  place(anchor)
  try {
    const info = await excerptOf(anchor.href)
    if (mine !== token) return
    const title = Object.assign(document.createElement("strong"), { className: "pf-peek-title", textContent: info.title })
    const parts = [title]
    if (info.badges.length > 0) {
      const row = Object.assign(document.createElement("div"), { className: "pf-peek-badges" })
      for (const text of info.badges) row.append(Object.assign(document.createElement("span"), { className: "pf-chip", textContent: text }))
      parts.push(row)
    }
    if (info.lede) parts.push(Object.assign(document.createElement("p"), { className: "pf-peek-text", textContent: info.lede }))
    parts.push(Object.assign(document.createElement("p"), { className: "pf-peek-source", textContent: `From ${info.path}` }))
    fill(anchor.dataset.kind, parts)
  } catch {
    if (mine !== token) return
    fill(anchor.dataset.kind, [Object.assign(document.createElement("p"), { className: "pf-peek-text", textContent: "This record could not be read. Open it to see why." })])
  }
  place(anchor)
}

function hidePeek() {
  clearTimeout(timer)
  token++
  if (current) current.removeAttribute("aria-describedby")
  current = undefined
  if (card) card.hidden = true
}

// --- The same ID, lit wherever it appears on the page ---------------------------------------------------------------------------------------
function light(id, on) {
  for (const el of document.querySelectorAll(`.sl-markdown-content a.pf-ent`)) if (el.dataset.id === id) el.classList.toggle("pf-lit", on)
  for (const sec of document.querySelectorAll(".pf-sec")) sec.toggleAttribute("data-has-lit", on && sec.querySelector(".pf-lit") !== null)
}

function initEntities() {
  if (document.body.dataset.entReady) return
  document.body.dataset.entReady = "1"
  const entity = (e) => (e.target instanceof Element ? e.target.closest(".sl-markdown-content a.pf-ent") : null)
  document.addEventListener("pointerover", (e) => {
    const a = entity(e)
    if (!a || a === current || e.pointerType === "touch") return
    light(a.dataset.id, true)
    clearTimeout(timer)
    timer = setTimeout(() => void showPeek(a), 220)
  })
  document.addEventListener("pointerout", (e) => {
    const a = entity(e)
    if (!a || a.contains(e.relatedTarget)) return
    light(a.dataset.id, false)
    hidePeek()
  })
  document.addEventListener("focusin", (e) => {
    const a = entity(e)
    if (!a) return
    light(a.dataset.id, true)
    void showPeek(a)
  })
  document.addEventListener("focusout", (e) => {
    const a = entity(e)
    if (!a) return
    light(a.dataset.id, false)
    hidePeek()
  })
  document.addEventListener("keydown", (e) => e.key === "Escape" && hidePeek())
  addEventListener("scroll", hidePeek, { passive: true })
}

// --- Grids -----------------------------------------------------------------------------------------------------------------------------------
const interactive = (target) => target instanceof Element && target.closest("a, button, input, select, textarea, summary")

function initGrid(grid) {
  const table = grid.querySelector("table")
  const body = table?.tBodies[0]
  if (!table || !body) return
  const heads = [...(table.tHead?.querySelectorAll("th") ?? [])].map((th) => th.textContent.trim())
  const dataRows = () => [...body.rows].filter((r) => !r.classList.contains("pf-detail"))
  const total = dataRows().length

  const closeDetails = () => {
    for (const d of body.querySelectorAll(".pf-detail")) d.remove()
    for (const r of dataRows()) if (r.hasAttribute("aria-expanded")) r.setAttribute("aria-expanded", "false")
  }

  // A row opens into its columns when the table has more of them than the page can show side by side.
  const clipped = heads.length >= 6 || table.scrollWidth > grid.clientWidth + 1
  if (heads.length >= 4 && clipped) {
    const toggle = (row) => {
      const open = row.getAttribute("aria-expanded") === "true"
      if (open) {
        row.nextElementSibling?.classList.contains("pf-detail") && row.nextElementSibling.remove()
        row.setAttribute("aria-expanded", "false")
        return
      }
      const dl = document.createElement("dl")
      dl.className = "pf-dl"
      ;[...row.cells].forEach((cell, i) => {
        const group = document.createElement("div")
        const dt = document.createElement("dt")
        dt.textContent = heads[i] ?? ""
        const dd = document.createElement("dd")
        dd.append(...[...cell.childNodes].map((n) => n.cloneNode(true)))
        group.append(dt, dd)
        dl.append(group)
      })
      const detail = document.createElement("tr")
      detail.className = "pf-detail"
      const cell = detail.insertCell()
      cell.colSpan = row.cells.length
      cell.append(dl)
      row.after(detail)
      row.setAttribute("aria-expanded", "true")
      detail.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180, easing: EASE })
    }
    for (const row of dataRows()) {
      row.tabIndex = 0
      row.setAttribute("aria-expanded", "false")
      row.title = "Enter shows every column of this row"
    }
    body.addEventListener("click", (e) => {
      const row = e.target instanceof Element ? e.target.closest("tr") : null
      if (!row || row.classList.contains("pf-detail") || interactive(e.target) || !row.hasAttribute("aria-expanded")) return
      toggle(row)
    })
    body.addEventListener("keydown", (e) => {
      const row = e.target instanceof Element && e.target.matches("tr[aria-expanded]") ? e.target : null
      if (!row) return
      if (e.key === "Enter" || e.key === " ") (e.preventDefault(), toggle(row))
      else if (e.key === "Escape" && row.getAttribute("aria-expanded") === "true") toggle(row)
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const rows = dataRows().filter((r) => !r.hidden)
        const next = rows[rows.indexOf(row) + (e.key === "ArrowDown" ? 1 : -1)]
        if (next) (e.preventDefault(), next.focus())
      }
    })
  }

  // Columns: long text gets room to read, short values (IDs, dates, counts, badges) stay on one line.
  const rows0 = dataRows()
  heads.forEach((_, i) => {
    const lengths = rows0.map((r) => r.cells[i]?.textContent.trim().length ?? 0)
    if (lengths.length === 0) return
    const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length
    const kind = mean > 60 ? "pf-col-long" : Math.max(...lengths, heads[i].length) <= 14 ? "pf-col-short" : ""
    if (!kind) return
    table.tHead?.rows[0]?.cells[i]?.classList.add(kind)
    for (const r of rows0) r.cells[i]?.classList.add(kind)
  })

  // A long table shows its first rows; the rest are a click away, and the filter searches them all.
  const FOLD_AT = 15
  const FOLD_TO = 10
  let unfolded = false
  let filtering = false
  let more
  const fold = () => {
    const rows = dataRows()
    const folding = !unfolded && !filtering && rows.length > FOLD_AT
    rows.forEach((r, i) => r.classList.toggle("pf-folded", folding && i >= FOLD_TO))
    if (!more) return
    more.hidden = filtering
    more.textContent = unfolded ? "Show the first rows only" : `Show all ${rows.length} rows`
    more.setAttribute("aria-expanded", String(unfolded))
  }
  if (total > FOLD_AT) {
    more = document.createElement("button")
    more.type = "button"
    more.className = "pf-more"
    more.addEventListener("click", () => {
      unfolded = !unfolded
      closeDetails()
      fold()
      if (!unfolded) grid.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })
    })
    grid.append(more)
    fold()
  }

  // Sorting moves rows; a detail row must not be left behind, and the first rows are the first after the sort.
  const resorted = () => setTimeout(fold, 0)
  table.addEventListener("click", (e) => e.target instanceof Element && e.target.closest("th") && (closeDetails(), resorted()), true)
  table.addEventListener("keydown", (e) => e.target instanceof Element && e.target.closest("th") && (e.key === "Enter" || e.key === " ") && (closeDetails(), resorted()), true)

  // A filter and a count, for tables with enough rows to need them.
  if (total >= 6 && heads.length >= 3) {
    const bar = document.createElement("div")
    bar.className = "pf-bar"
    const input = document.createElement("input")
    input.type = "search"
    input.placeholder = "Filter rows"
    input.setAttribute("aria-label", "Filter the rows of this table")
    const count = document.createElement("span")
    count.className = "pf-bar-count"
    count.setAttribute("role", "status")
    count.textContent = `${total} rows`
    bar.append(input, count)
    if (clipped && heads.length >= 4) bar.append(Object.assign(document.createElement("span"), { className: "pf-bar-hint", textContent: "Enter on a row shows all its columns" }))
    grid.prepend(bar)
    input.addEventListener("input", () => {
      closeDetails()
      const q = input.value.trim().toLowerCase()
      let shown = 0
      for (const row of dataRows()) {
        const hit = q === "" || row.textContent.toLowerCase().includes(q)
        row.hidden = !hit
        if (hit) shown++
      }
      count.textContent = q === "" ? `${total} rows` : `${shown} of ${total} rows`
      filtering = q !== ""
      fold()
    })
    input.addEventListener("keydown", (e) => e.key === "Escape" && input.value !== "" && ((input.value = ""), input.dispatchEvent(new Event("input")), e.stopPropagation()))
  }
}

function initGrids() {
  for (const grid of document.querySelectorAll(".sl-markdown-content .pf-grid")) {
    if (grid.dataset.ready) continue
    grid.dataset.ready = "1"
    initGrid(grid)
  }
}

let queued = false
function init() {
  initEntities()
  initGrids()
}
function later() {
  if (queued) return
  queued = true
  requestAnimationFrame(() => {
    queued = false
    init()
  })
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init)
else init()
// The dev server writes pages again when the study changes; Starlight swaps the content without a reload.
new MutationObserver(later).observe(document.documentElement, { childList: true, subtree: true })
