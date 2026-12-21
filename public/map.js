// The study map (home page): drag a node, drag the background to pan, scroll to zoom, hover or focus a node to light up its lineage and see where it stands.
// No dependencies. It only changes how the recorded data is shown: positions live in this browser (localStorage), never in the study, and no value is ever changed.
// A click on a node is an ordinary link that opens the page in a new tab; a drag never opens it.

const NS = "http://www.w3.org/2000/svg"
const MIN_ZOOM = 0.2
const MAX_ZOOM = 2.5
const DRAG_PX = 4

function initMaps() {
  for (const root of document.querySelectorAll(".pf-map")) {
    if (root.dataset.ready) continue
    const canvas = root.querySelector(".pf-map-canvas")
    const svg = root.querySelector("svg.pf-map-svg")
    if (!canvas || !svg) continue
    root.dataset.ready = "1"
    new StudyMap(root, canvas, svg)
  }
}

class StudyMap {
  constructor(root, canvas, svg) {
    this.root = root
    this.canvas = canvas
    this.svg = svg
    this.world = svg.querySelector(".pf-world")
    this.inspector = root.querySelector(".pf-map-inspector")
    this.hint = this.inspector.innerHTML
    this.key = `pf-map:${root.dataset.study ?? ""}`
    this.view = { k: 1, tx: 0, ty: 0 }
    this.pinned = undefined
    this.drag = undefined
    this.suppress = false
    this.frame = 0

    this.nodes = new Map()
    for (const el of svg.querySelectorAll(".pf-node")) {
      const x = Number(el.dataset.x)
      const y = Number(el.dataset.y)
      this.nodes.set(el.dataset.id, { el, id: el.dataset.id, x, y, x0: x, y0: y, w: Number(el.dataset.w), h: Number(el.dataset.h), info: parse(el.dataset.info) })
    }
    this.edges = [...svg.querySelectorAll(".pf-edge")].map((el) => ({ el, from: el.dataset.from, to: el.dataset.to }))
    this.restore()
    for (const n of this.nodes.values()) this.place(n)
    this.drawEdges()
    this.bind()
    this.fit(false)
  }

  // --- Positions, kept in this browser per study ------------------------------------------------------------------------------------------------
  restore() {
    let saved
    try {
      saved = JSON.parse(localStorage.getItem(this.key) ?? "{}")
    } catch {
      return
    }
    for (const [id, pos] of Object.entries(saved ?? {})) {
      const n = this.nodes.get(id)
      if (n && Array.isArray(pos) && Number.isFinite(pos[0]) && Number.isFinite(pos[1])) [n.x, n.y] = pos
    }
  }

  save() {
    const moved = {}
    for (const n of this.nodes.values()) if (n.x !== n.x0 || n.y !== n.y0) moved[n.id] = [Math.round(n.x), Math.round(n.y)]
    try {
      if (Object.keys(moved).length > 0) localStorage.setItem(this.key, JSON.stringify(moved))
      else localStorage.removeItem(this.key)
    } catch {
      // Storage may be blocked. The layout then lasts until the page is closed.
    }
    this.root.classList.toggle("pf-moved", Object.keys(moved).length > 0)
  }

  place(n) {
    n.el.setAttribute("transform", `translate(${n.x} ${n.y})`)
  }

  /** The same rule as `edgePath` in src/derive/map.ts: out of the right side of the source, into the left side of the target. */
  drawEdges(only) {
    for (const e of this.edges) {
      if (only && e.from !== only && e.to !== only) continue
      const a = this.nodes.get(e.from)
      const b = this.nodes.get(e.to)
      const x1 = a.x + a.w
      const y1 = a.y + a.h / 2
      const y2 = b.y + b.h / 2
      const xm = x1 + (b.x - x1) / 2
      e.el.setAttribute("d", `M${x1} ${y1} C${xm} ${y1} ${xm} ${y2} ${b.x} ${y2}`)
    }
  }

  // --- View: pan and zoom -----------------------------------------------------------------------------------------------------------------------
  apply() {
    this.world.setAttribute("transform", `translate(${this.view.tx} ${this.view.ty}) scale(${this.view.k})`)
  }

  /** The part of the canvas that is not under a panel, in canvas pixels. */
  usable() {
    const c = this.canvas.getBoundingClientRect()
    const box = (sel) => this.root.querySelector(sel)?.getBoundingClientRect()
    const bar = box(".pf-map-bar")
    const side = box(".pf-map-side")
    const inspector = box(".pf-map-inspector")
    const wide = c.width > 760
    const left = 16
    const top = bar ? bar.bottom - c.top + 12 : 16
    const right = c.width - (wide && side ? c.right - side.left + 16 : 16)
    const bottom = c.height - (inspector ? c.bottom - inspector.top + 12 : 16)
    return { left, top, right: Math.max(right, left + 120), bottom: Math.max(bottom, top + 120) }
  }

  bounds() {
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (const n of this.nodes.values()) {
      x0 = Math.min(x0, n.x)
      y0 = Math.min(y0, n.y)
      x1 = Math.max(x1, n.x + n.w)
      y1 = Math.max(y1, n.y + n.h)
    }
    return { x0, y0, x1, y1 }
  }

  fit(animate = true) {
    const u = this.usable()
    const b = this.bounds()
    if (!Number.isFinite(b.x0)) return
    const pad = 28
    const k = clamp(Math.min((u.right - u.left - 2 * pad) / (b.x1 - b.x0), (u.bottom - u.top - 2 * pad) / (b.y1 - b.y0), 1), MIN_ZOOM, MAX_ZOOM)
    const tx = (u.left + u.right) / 2 - ((b.x0 + b.x1) / 2) * k
    const ty = (u.top + u.bottom) / 2 - ((b.y0 + b.y1) / 2) * k
    this.go({ k, tx, ty }, animate)
  }

  zoomAt(px, py, factor, animate = false) {
    const k = clamp(this.view.k * factor, MIN_ZOOM, MAX_ZOOM)
    const r = k / this.view.k
    this.go({ k, tx: px - (px - this.view.tx) * r, ty: py - (py - this.view.ty) * r }, animate)
  }

  zoomCentre(factor) {
    const u = this.usable()
    this.zoomAt((u.left + u.right) / 2, (u.top + u.bottom) / 2, factor, true)
  }

  /** Moves the view to `target`; eased unless the visitor prefers reduced motion. */
  go(target, animate) {
    cancelAnimationFrame(this.frame)
    if (!animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.view = target
      this.apply()
      return
    }
    const from = { ...this.view }
    const start = performance.now()
    const step = (now) => {
      const t = Math.min(1, (now - start) / 220)
      const e = 1 - Math.pow(1 - t, 3)
      this.view = { k: from.k + (target.k - from.k) * e, tx: from.tx + (target.tx - from.tx) * e, ty: from.ty + (target.ty - from.ty) * e }
      this.apply()
      if (t < 1) this.frame = requestAnimationFrame(step)
    }
    this.frame = requestAnimationFrame(step)
  }

  /** Brings a node to the middle of the free area, at a readable zoom. */
  centreOn(id) {
    const n = this.nodes.get(id)
    if (!n) return
    const u = this.usable()
    const k = clamp(Math.max(this.view.k, 0.8), MIN_ZOOM, MAX_ZOOM)
    this.go({ k, tx: (u.left + u.right) / 2 - (n.x + n.w / 2) * k, ty: (u.top + u.bottom) / 2 - (n.y + n.h / 2) * k }, true)
  }

  /** Pans just enough to show a node that keyboard focus reached outside the free area. */
  reveal(n) {
    const u = this.usable()
    const { k, tx, ty } = this.view
    const l = n.x * k + tx
    const r = (n.x + n.w) * k + tx
    const t = n.y * k + ty
    const b = (n.y + n.h) * k + ty
    let dx = 0
    let dy = 0
    if (l < u.left) dx = u.left - l + 16
    else if (r > u.right) dx = u.right - r - 16
    if (t < u.top) dy = u.top - t + 16
    else if (b > u.bottom) dy = u.bottom - b - 16
    if (dx || dy) this.go({ k, tx: tx + dx, ty: ty + dy }, true)
  }

  // --- Lineage and inspector -------------------------------------------------------------------------------------------------------------------
  walk(start, key, other) {
    const seen = new Set([start])
    const queue = [start]
    while (queue.length) {
      const id = queue.pop()
      for (const e of this.edges) {
        if (e[key] !== id || seen.has(e[other])) continue
        seen.add(e[other])
        queue.push(e[other])
      }
    }
    return seen
  }

  light(id) {
    const up = this.walk(id, "to", "from")
    const down = this.walk(id, "from", "to")
    this.svg.classList.add("pf-lit")
    for (const [nid, n] of this.nodes) n.el.classList.toggle("pf-hot", up.has(nid) || down.has(nid))
    for (const e of this.edges) e.el.classList.toggle("pf-hot", (up.has(e.from) && up.has(e.to)) || (down.has(e.from) && down.has(e.to)))
  }

  clear() {
    this.svg.classList.remove("pf-lit")
    for (const n of this.nodes.values()) n.el.classList.remove("pf-hot")
    for (const e of this.edges) e.el.classList.remove("pf-hot")
  }

  /** Shows a node, or the pinned one, or nothing. */
  show(id) {
    const shown = id ?? this.pinned
    if (shown) {
      this.light(shown)
      this.inspect(this.nodes.get(shown)?.info)
    } else {
      this.clear()
      this.inspector.innerHTML = this.hint
    }
  }

  pin(id) {
    this.pinned = id
    for (const n of this.nodes.values()) n.el.classList.toggle("pf-pinned", n.id === id)
    this.show()
  }

  inspect(info) {
    if (!info) return
    const box = this.inspector
    box.replaceChildren()
    const add = (tag, className, text) => {
      const el = document.createElement(tag)
      if (className) el.className = className
      el.textContent = text
      box.append(el)
      return el
    }
    add("div", "pf-ins-kind", `${info.kind} ${info.id}`)
    add("div", "pf-ins-title", info.title)
    const row = document.createElement("div")
    row.className = "pf-ins-row"
    const badge = (text, name) => {
      const b = document.createElement("span")
      b.className = `pf-badge pf-${String(name).replace(/[^a-z0-9_-]+/gi, "-").toLowerCase()}`
      b.textContent = text
      row.append(b)
    }
    if (info.verdict) badge(`verdict: ${info.verdict.replace(/_/g, " ")}`, info.verdict)
    if (info.stage) badge(`stage: ${info.stage.name}`, info.stage.done ? "done" : "partial")
    if (info.stale) badge("stale", "stale")
    if (info.info) {
      const t = document.createElement("span")
      t.className = "pf-ins-info"
      t.textContent = info.info
      row.append(t)
    }
    if (row.childNodes.length) box.append(row)
    if (info.stage && !info.stage.done) {
      add("div", "pf-ins-next", `Next: ${info.stage.skill}`)
      if (info.stage.reason) add("div", "pf-ins-why", info.stage.reason)
    }
    if (info.gaps.length) {
      const ul = document.createElement("ul")
      ul.className = "pf-ins-gaps"
      for (const g of info.gaps) {
        const li = document.createElement("li")
        const strong = document.createElement("strong")
        strong.textContent = g.label
        li.append(strong, ` ${g.detail}`)
        ul.append(li)
      }
      box.append(ul)
    } else if (info.stage?.done || info.kind !== "Hypothesis") add("div", "pf-ins-why", "No gaps are recorded.")
    const open = document.createElement("a")
    open.className = "pf-open pf-ins-open"
    open.href = info.href
    open.target = "_blank"
    open.rel = "noopener"
    open.textContent = "Open in a new tab"
    box.append(open)
  }

  // --- Input -----------------------------------------------------------------------------------------------------------------------------------
  bind() {
    const { svg, root } = this
    svg.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !e.isPrimary) return
      const el = e.target instanceof Element ? e.target.closest(".pf-node") : null
      const n = el ? this.nodes.get(el.dataset.id) : undefined
      this.drag = { n, id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: n?.x ?? 0, oy: n?.y ?? 0, tx: this.view.tx, ty: this.view.ty, moved: false }
    })
    svg.addEventListener("pointermove", (e) => {
      const d = this.drag
      if (!d || e.pointerId !== d.id) return
      const dx = e.clientX - d.sx
      const dy = e.clientY - d.sy
      if (!d.moved) {
        if (Math.hypot(dx, dy) < DRAG_PX) return
        d.moved = true
        // Capture only once it is a drag: capturing at the press would send the click to the canvas instead of the link.
        svg.setPointerCapture(e.pointerId)
        cancelAnimationFrame(this.frame)
        root.classList.add("pf-dragging")
        if (d.n) d.n.el.classList.add("pf-grabbed")
      }
      if (d.n) {
        d.n.x = d.ox + dx / this.view.k
        d.n.y = d.oy + dy / this.view.k
        this.place(d.n)
        this.drawEdges(d.n.id)
      } else {
        this.view.tx = d.tx + dx
        this.view.ty = d.ty + dy
        this.apply()
      }
    })
    const end = (e) => {
      const d = this.drag
      if (!d || e.pointerId !== d.id) return
      this.drag = undefined
      root.classList.remove("pf-dragging")
      d.n?.el.classList.remove("pf-grabbed")
      if (d.moved) {
        this.suppress = true
        setTimeout(() => (this.suppress = false), 0)
        if (d.n) this.save()
      } else if (!d.n && this.pinned) this.pin(undefined)
    }
    svg.addEventListener("pointerup", end)
    svg.addEventListener("pointercancel", end)
    // A drag that ends over a node must not open it.
    svg.addEventListener(
      "click",
      (e) => {
        if (!this.suppress) return
        e.preventDefault()
        e.stopPropagation()
      },
      true,
    )
    svg.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault()
        const r = svg.getBoundingClientRect()
        const lines = e.deltaMode === 1 ? 16 : 1
        this.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * lines * (e.ctrlKey ? 0.01 : 0.0016)))
      },
      { passive: false },
    )

    for (const n of this.nodes.values()) {
      n.el.addEventListener("mouseenter", () => !this.drag && this.show(n.id))
      n.el.addEventListener("mouseleave", () => !this.drag && this.show())
      n.el.addEventListener("focus", () => {
        this.reveal(n)
        this.show(n.id)
      })
      n.el.addEventListener("blur", () => this.show())
    }

    this.canvas.addEventListener("keydown", (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return
      const step = 80
      const move = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key]
      if (move) this.go({ ...this.view, tx: this.view.tx + move[0], ty: this.view.ty + move[1] }, true)
      else if (e.key === "+" || e.key === "=") this.zoomCentre(1.25)
      else if (e.key === "-" || e.key === "_") this.zoomCentre(0.8)
      else if (e.key === "0") this.fit()
      else return
      e.preventDefault()
    })

    root.querySelector(".pf-map-tools")?.addEventListener("click", (e) => {
      const act = e.target instanceof Element ? e.target.closest("[data-act]")?.dataset.act : undefined
      if (act === "in") this.zoomCentre(1.25)
      else if (act === "out") this.zoomCentre(0.8)
      else if (act === "fit") this.fit()
      else if (act === "reset") {
        for (const n of this.nodes.values()) {
          n.x = n.x0
          n.y = n.y0
          this.place(n)
        }
        this.drawEdges()
        this.save()
        this.fit()
      }
    })

    root.querySelector(".pf-map-side")?.addEventListener("click", (e) => {
      const t = e.target instanceof Element ? e.target : undefined
      const locate = t?.closest("[data-focus]")
      if (locate) {
        const id = locate.dataset.focus
        this.pin(id)
        this.centreOn(id)
      }
      const toggle = t?.closest(".pf-side-toggle")
      if (toggle) {
        const open = toggle.getAttribute("aria-expanded") !== "true"
        toggle.setAttribute("aria-expanded", String(open))
        root.classList.toggle("pf-side-collapsed", !open)
      }
    })
    this.save()
  }
}

function parse(text) {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n))
}

initMaps()
