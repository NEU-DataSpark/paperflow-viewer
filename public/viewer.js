// Interaction for the pages the viewer writes. No dependencies. Everything here only changes how the recorded data is shown:
// it lights up lineage, explains a number on hover, sorts a table and re-checks a hash. It never changes a value.

// --- Lineage graph: light up everything a node depends on and everything that depends on it --------------------------------------------------------
function initGraphs() {
  for (const svg of document.querySelectorAll("svg.pf-graph-svg")) {
    if (svg.dataset.ready) continue
    svg.dataset.ready = "1"
    const edges = [...svg.querySelectorAll(".pf-edge")].map((e) => ({ el: e, from: e.dataset.from, to: e.dataset.to }))
    const nodes = new Map([...svg.querySelectorAll(".pf-node")].map((n) => [n.dataset.id, n]))
    const walk = (start, key, other) => {
      const seen = new Set([start])
      const queue = [start]
      while (queue.length) {
        const id = queue.pop()
        for (const e of edges) {
          if (e[key] !== id || seen.has(e[other])) continue
          seen.add(e[other])
          queue.push(e[other])
        }
      }
      return seen
    }
    const light = (id) => {
      const up = walk(id, "to", "from")
      const down = walk(id, "from", "to")
      svg.classList.add("pf-lit")
      for (const [nid, n] of nodes) n.classList.toggle("pf-hot", up.has(nid) || down.has(nid))
      for (const e of edges) e.el.classList.toggle("pf-hot", (up.has(e.from) && up.has(e.to)) || (down.has(e.from) && down.has(e.to)))
    }
    const clear = () => {
      svg.classList.remove("pf-lit")
      for (const n of nodes.values()) n.classList.remove("pf-hot")
      for (const e of edges) e.el.classList.remove("pf-hot")
    }
    for (const [id, n] of nodes) {
      n.addEventListener("mouseenter", () => light(id))
      n.addEventListener("focus", () => light(id))
      n.addEventListener("mouseleave", clear)
      n.addEventListener("blur", clear)
    }
  }
}

// --- Popover for a number or a citation in the report -----------------------------------------------------------------------------------------------
let pop
function popover() {
  if (pop) return pop
  pop = document.createElement("div")
  pop.className = "pf-pop"
  pop.setAttribute("role", "tooltip")
  pop.hidden = true
  document.body.append(pop)
  return pop
}

function showPop(target) {
  let info
  try {
    info = JSON.parse(target.dataset.pop)
  } catch {
    return
  }
  const box = popover()
  box.replaceChildren()
  const title = document.createElement("strong")
  title.textContent = info.title
  box.append(title)
  for (const line of info.lines ?? []) {
    const p = document.createElement("div")
    p.textContent = line
    box.append(p)
  }
  if (info.code) {
    const c = document.createElement("code")
    c.textContent = info.code
    box.append(c)
  }
  box.hidden = false
  const r = target.getBoundingClientRect()
  const w = box.offsetWidth
  box.style.left = `${Math.max(8, Math.min(window.scrollX + r.left, window.scrollX + document.documentElement.clientWidth - w - 8))}px`
  box.style.top = `${window.scrollY + r.bottom + 6}px`
}

function hidePop() {
  if (pop) pop.hidden = true
}

function initPopovers() {
  if (document.body.dataset.popReady) return
  document.body.dataset.popReady = "1"
  const find = (e) => (e.target instanceof Element ? e.target.closest("[data-pop]") : null)
  document.addEventListener("mouseover", (e) => {
    const t = find(e)
    if (t) showPop(t)
  })
  document.addEventListener("mouseout", (e) => {
    if (find(e)) hidePop()
  })
  document.addEventListener("focusin", (e) => {
    const t = find(e)
    if (t) showPop(t)
  })
  document.addEventListener("focusout", hidePop)
  document.addEventListener("keydown", (e) => e.key === "Escape" && hidePop())
}

// --- Sortable tables: the header of a column sorts by the recorded value in `data-sort`, else by the text ------------------------------------------------
function initTables() {
  for (const table of document.querySelectorAll("table.pf-sortable")) {
    if (table.dataset.ready) continue
    table.dataset.ready = "1"
    const body = table.tBodies[0]
    if (!body) continue
    table.tHead?.querySelectorAll("th").forEach((th, index) => {
      th.tabIndex = 0
      th.setAttribute("role", "columnheader")
      const sort = () => {
        const dir = th.getAttribute("aria-sort") === "ascending" ? "descending" : "ascending"
        table.tHead.querySelectorAll("th").forEach((x) => x.removeAttribute("aria-sort"))
        th.setAttribute("aria-sort", dir)
        const key = (row) => {
          const cell = row.cells[index]
          return cell?.dataset.sort ?? cell?.textContent ?? ""
        }
        const rows = [...body.rows]
        rows.sort((a, b) => {
          const x = key(a)
          const y = key(b)
          const nx = Number(x)
          const ny = Number(y)
          const result = x !== "" && y !== "" && Number.isFinite(nx) && Number.isFinite(ny) ? nx - ny : x.localeCompare(y, undefined, { numeric: true })
          return dir === "ascending" ? result : -result
        })
        body.append(...rows)
      }
      th.addEventListener("click", sort)
      th.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), sort()))
    })
  }
}

// --- Hash check: hash the bytes of the data file the page carries and compare with the sha256 the product recorded ---------------------------------------
async function initHashChecks() {
  for (const el of document.querySelectorAll("[data-verify-sha]")) {
    if (el.dataset.ready) continue
    el.dataset.ready = "1"
    const result = el.querySelector(".pf-verify-result")
    if (!result) continue
    if (!globalThis.crypto?.subtle) {
      result.textContent = "cannot check here: the browser only hashes on https or localhost"
      continue
    }
    try {
      const bytes = Uint8Array.from(atob(el.dataset.verifyB64), (c) => c.charCodeAt(0))
      const digest = await crypto.subtle.digest("SHA-256", bytes)
      const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")
      const ok = hex === el.dataset.verifySha
      el.classList.add(ok ? "pf-verified" : "pf-mismatch")
      result.textContent = ok ? "matches in this browser" : "DOES NOT MATCH the recorded hash"
    } catch {
      result.textContent = "could not be checked"
    }
  }
}

function init() {
  initGraphs()
  initPopovers()
  initTables()
  void initHashChecks()
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init)
else init()
// The dev server writes pages again when the study changes; Starlight swaps the content without a reload.
new MutationObserver(() => init()).observe(document.documentElement, { childList: true, subtree: true })
