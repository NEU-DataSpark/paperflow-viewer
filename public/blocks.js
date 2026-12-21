// Interaction for the blocks of a study page (see src/render/blocks.ts). No dependencies. It only changes how the recorded data is shown:
// it never changes a value, never writes to the study and keeps no state outside the page.
//
//   - Entities (`a.pf-ent`): a peek card with an excerpt of the page they link to, and the same ID lit up wherever else it appears on this page.
//   - Grids (`.pf-grid`): a filter, a row count and a detail view of a row. Enter or a click opens the row, Escape closes it.

const EASE = "cubic-bezier(0.16, 1, 0.3, 1)"
const KIND = { source: "Source", hypothesis: "Hypothesis", question: "Question", dataset: "Dataset", rule: "Rule", product: "Product", section: "Report section" }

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

/** What the linked page says about itself: its title, the badges of its status line and verdict, and its first paragraph. Copied as it is. */
async function excerptOf(href) {
  const url = new URL(href, location.href)
  url.hash = ""
  const key = url.pathname
  if (!excerpts.has(key)) {
    excerpts.set(
      key,
      fetch(url)
        .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
        .then((html) => {
          const doc = new DOMParser().parseFromString(html, "text/html")
          const body = doc.querySelector(".sl-markdown-content")
          const lede = [...(body?.querySelectorAll(":scope > p") ?? [])].find((p) => !p.classList.contains("pf-status") && p.textContent.trim() !== "")
          const badges = [...(body?.querySelectorAll(".pf-status .pf-badge, [data-sec='verdict'] .pf-badge") ?? [])].slice(0, 4).map((b) => b.textContent.trim())
          return { title: doc.querySelector("h1")?.textContent.trim() ?? key, badges: [...new Set(badges)], lede: clip(lede?.textContent.trim() ?? "", 220), path: key }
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

  // Sorting moves rows; a detail row must not be left behind.
  table.addEventListener("click", (e) => e.target instanceof Element && e.target.closest("th") && closeDetails(), true)
  table.addEventListener("keydown", (e) => e.target instanceof Element && e.target.closest("th") && (e.key === "Enter" || e.key === " ") && closeDetails(), true)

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
