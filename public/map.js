// The study map (home page): drag a node, drag the background to pan, scroll to zoom, hover or focus a node to light up its lineage and see where it stands.
// Find (press F) dims what does not match and lists the matches; the arrow keys walk from a focused node along its lines; a minimap shows the part in view; the cards show more as you zoom in.
// Three views of the same records: the whole map (compact cards when full ones would be too small to read), a focus on what the selected cards read from and feed,
// and a matrix of which records stand behind which hypothesis and section (public/map-views.js). The selection and the search carry from one view to another.
// No dependencies. It only changes how the recorded data is shown: positions live in this browser (localStorage), never in the study, and no value is ever changed.
// A click on a node is an ordinary link that opens the page in a new tab; a drag never opens it.

const MIN_ZOOM = 0.2
const MAX_ZOOM = 2.5
const DRAG_PX = 4
// Lines between two cards of one column, as in src/derive/map.ts.
const STEM = 9
const ENTRY = 14
const CORNER = 5
// Semantic zoom: below FAR a card shows only its name, from NEAR on it shows one more line.
const FAR = 0.5
const NEAR = 1.1
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches
const easeOut = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t))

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
    this.selected = new Set()
    this.mode = "all"
    this.sig = ""
    this.drag = undefined
    this.suppress = false
    this.frame = 0

    this.nodes = new Map()
    for (const el of svg.querySelectorAll(".pf-node")) {
      const x = Number(el.dataset.x)
      const y = Number(el.dataset.y)
      const info = parse(el.dataset.info)
      const fields = fieldsOf(info)
      this.nodes.set(el.dataset.id, {
        el,
        id: el.dataset.id,
        col: el.dataset.col,
        group: el.dataset.group,
        order: this.nodes.size,
        rect: el.querySelector("rect"),
        bar: el.querySelector(".pf-paper-bar"),
        x,
        y,
        x0: x,
        y0: y,
        w: Number(el.dataset.w),
        h: Number(el.dataset.h),
        full: { w: Number(el.dataset.w), h: Number(el.dataset.h) },
        info,
        fields,
        hay: fields.join(" ").toLowerCase(),
      })
    }
    this.edges = [...svg.querySelectorAll(".pf-edge")].map((el) => ({ el, from: el.dataset.from, to: el.dataset.to, rel: el.dataset.rel, tree: "tree" in el.dataset }))
    // How far a card stands in from its column, read from where the server put it.
    for (const col of new Set([...this.nodes.values()].map((n) => n.col))) {
      const list = [...this.nodes.values()].filter((n) => n.col === col)
      const left = Math.min(...list.map((n) => n.x))
      for (const n of list) {
        n.depth = n.group ? 0 : Math.round((n.x - left) / 22)
      }
    }
    // On a narrow screen the panel starts closed, so the map gets the room.
    if (canvas.clientWidth <= 760) this.collapse(true)
    this.lod = ""
    this.shown = undefined
    this.query = ""
    this.filters = new Set()
    this.matched = undefined
    this.results = []
    this.active = -1
    this.matrix = root.querySelector(".pf-matrix")
    this.focusBar = root.querySelector(".pf-focus-bar")
    this.mini = new Minimap(this)
    this.bind()
    this.bindFind()
    this.bindViews()
    this.resume()
    // The map assembles once (CSS keyframes under .pf-intro); the class goes when it is done, so a later hover does not replay it.
    setTimeout(() => svg.classList.remove("pf-intro"), 1800)
  }

  collapse(closed) {
    this.root.classList.toggle("pf-side-collapsed", closed)
    this.root.querySelector(".pf-side-toggle")?.setAttribute("aria-expanded", String(!closed))
  }

  // --- Views -----------------------------------------------------------------------------------------------------------------------------------
  bindViews() {
    this.root.querySelector(".pf-views")?.addEventListener("click", (e) => {
      const view = e.target instanceof Element ? e.target.closest("[data-view]")?.dataset.view : undefined
      if (view) this.setView(view)
    })
    this.focusBar?.addEventListener("click", (e) => {
      const t = e.target instanceof Element ? e.target : undefined
      const drop = t?.closest("[data-drop]")?.dataset.drop
      if (drop) this.toggle(drop)
      else if (t?.closest(".pf-focus-clear")) this.pin(undefined)
    })
    this.bindMatrix()
    let timer
    window.addEventListener("resize", () => {
      clearTimeout(timer)
      timer = setTimeout(() => this.refresh(false), 120)
    })
  }

  /** The view and the selection of this tab, so a study that changes (and reloads the page) does not lose them. */
  resume() {
    let saved
    try {
      saved = JSON.parse(sessionStorage.getItem(this.key) ?? "{}")
    } catch {
      saved = {}
    }
    for (const id of saved?.selected ?? []) if (this.nodes.has(id)) this.selected.add(id)
    this.setView(["focus", "matrix"].includes(saved?.view) ? saved.view : "all", false)
    this.markSelected()
    this.show()
  }

  remember() {
    try {
      sessionStorage.setItem(this.key, JSON.stringify({ view: this.mode, selected: [...this.selected] }))
    } catch {
      // Storage may be blocked. The view then lasts until the page is closed.
    }
  }

  setView(mode, animate = true) {
    const from = this.mode
    this.mode = mode
    for (const b of this.root.querySelectorAll("[data-view]")) b.setAttribute("aria-pressed", String(b.dataset.view === mode))
    this.root.dataset.view = mode
    this.matrix.hidden = mode !== "matrix"
    // A focus needs a card to start from: the first hypothesis, which the bar names and lets go of.
    if (mode === "focus" && this.selected.size === 0) {
      const first = [...this.nodes.values()].find((n) => n.col === "hypothesis") ?? this.nodes.values().next().value
      if (first) this.selected.add(first.id)
      this.markSelected()
    }
    if (mode === "matrix") this.drawMatrix()
    // Coming out of the matrix there is nothing on screen to glide from.
    this.refresh(animate && from !== "matrix" && mode !== "matrix")
    this.show()
    this.remember()
  }

  /** Lays the cards out for the view and the size of the window, and brings them there. */
  refresh(animate = true) {
    this.renderFocusBar()
    if (this.mode === "matrix") return this.placeMatrix()
    const focus = this.mode === "focus" ? pfViews.focusSet(this.edges, [...this.selected]) : undefined
    const shown = [...this.nodes.values()].filter((n) => !focus || focus.ids.has(n.id)).sort((a, b) => a.order - b.order)
    const u = this.usable()
    const layout = pfViews.arrange(
      shown.map((n) => ({ id: n.id, col: n.col, group: n.group, depth: n.depth, ...n.full })),
      { w: u.right - u.left - 2 * PAD, h: u.bottom - u.top - 2 * PAD },
    )
    this.form = layout.form
    this.sig = focus ? "" : `${layout.form}:${layout.rows}`
    const saved = focus ? {} : this.restore()
    const moves = []
    for (const n of this.nodes.values()) {
      const to = layout.pos.get(n.id)
      const was = n.gone
      n.gone = !to
      n.el.classList.toggle("pf-gone", n.gone)
      if (!to) continue
      n.x0 = to.x
      n.y0 = to.y
      const [x, y] = saved[n.id] ?? [to.x, to.y]
      n.el.classList.toggle("pf-as-tile", layout.form === "tile")
      // A card that was not there arrives where it stands; the others glide from where they were.
      if (was) [n.x, n.y, n.w, n.h] = [x, y, to.w, to.h]
      moves.push({ n, from: [n.x, n.y, n.w, n.h], to: [x, y, to.w, to.h] })
    }
    this.placeHeads(layout)
    this.mini.shown()
    const target = this.bounds(moves.map((m) => ({ group: m.n.group, x: m.to[0], y: m.to[1], w: m.to[2], h: m.to[3] })))
    this.morph(moves, animate)
    // On a phone the whole of a large study would be specks: it opens on a readable corner, to be dragged, and "Fit all" still shows everything.
    this.fit(animate, target, this.canvas.clientWidth <= 760 ? PHONE_ZOOM : MIN_ZOOM)
    this.root.classList.toggle("pf-moved", Object.keys(saved).length > 0)
  }

  /** The column names and the frames of papers and posters, where the layout of the view puts them. */
  placeHeads(layout) {
    for (const el of this.svg.querySelectorAll(".pf-col[data-of]")) {
      const col = layout.cols.find((c) => c.col === el.dataset.of)
      el.classList.toggle("pf-gone", !col)
      if (col) el.setAttribute("x", col.x)
    }
    for (const el of this.svg.querySelectorAll(".pf-dock")) {
      const group = el.dataset.paper === undefined ? `poster:${el.dataset.poster}` : `paper:${el.dataset.paper}`
      const f = layout.frames.find((f) => f.group === group)
      el.classList.toggle("pf-gone", !f)
      if (!f) continue
      const rect = el.querySelector("rect")
      for (const [name, value] of Object.entries({ x: f.x, y: f.y, width: f.w, height: f.h })) rect.setAttribute(name, value)
      const label = el.querySelector("text")
      label.setAttribute("x", f.x + 14)
      label.setAttribute("y", f.y + 22)
    }
  }

  /** Cards glide to their new places and sizes, column after column, and the lines follow them. */
  morph(moves, animate) {
    cancelAnimationFrame(this.gliding)
    const set = ({ n, from, to }, e) => {
      ;[n.x, n.y, n.w, n.h] = to.map((v, i) => from[i] + (v - from[i]) * e)
      n.rect.setAttribute("width", n.w)
      n.rect.setAttribute("height", n.h)
      n.bar?.setAttribute("height", n.h)
      this.place(n)
    }
    const finish = () => {
      this.svg.classList.remove("pf-gliding")
      for (const m of moves) set(m, 1)
      this.drawEdges()
      this.mini.frame()
    }
    if (!animate || reduced()) return finish()
    // The column names and the frames do not glide: they step out while the cards move and come back where the cards arrive.
    this.svg.classList.add("pf-gliding")
    const start = performance.now()
    const step = (now) => {
      let done = true
      for (const m of moves) {
        const t = clamp((now - start - Math.max(0, COLUMN_ORDER.indexOf(m.n.col)) * 26) / 520, 0, 1)
        if (t < 1) done = false
        set(m, easeOut(t))
      }
      this.drawEdges()
      if (!done) this.gliding = requestAnimationFrame(step)
      else finish()
    }
    this.gliding = requestAnimationFrame(step)
  }

  renderFocusBar() {
    const bar = this.focusBar
    if (!bar) return
    const ids = [...this.selected]
    bar.hidden = ids.length === 0
    const name = (id) => this.nodes.get(id)?.info?.id ?? id
    const path = this.mode === "focus" ? pfViews.focusSet(this.edges, ids).path : undefined
    bar.querySelector(".pf-focus-what").textContent = path ? `Paths from ${name(path[0])} to ${name(path[1])}` : this.mode === "focus" ? "Showing what leads to and from" : "Selected"
    bar.querySelector(".pf-focus-chips").replaceChildren(
      ...ids.slice(0, CHIPS_MAX).map((id) => {
        const b = document.createElement("button")
        b.type = "button"
        b.className = "pf-sel-chip"
        b.dataset.drop = id
        b.setAttribute("aria-label", `Remove ${name(id)} from the selection`)
        b.title = this.nodes.get(id)?.info?.title ?? ""
        b.textContent = `${name(id)} ×`
        return b
      }),
      ...(ids.length > CHIPS_MAX ? [Object.assign(document.createElement("span"), { textContent: `+${ids.length - CHIPS_MAX} more` })] : []),
    )
  }

  // --- Matrix ----------------------------------------------------------------------------------------------------------------------------------
  /** Rows are records, columns what gathers them; a filled square is one line of the map, an outlined one a way through other records. */
  drawMatrix() {
    const nodes = [...this.nodes.values()].sort((a, b) => a.order - b.order)
    const { cols, rows, relation } = pfViews.correspondences(nodes, this.edges)
    const el = (tag, props = {}, children = []) => {
      const x = document.createElement(tag)
      Object.assign(x, props)
      x.append(...children)
      return x
    }
    const head = (n, scope) => {
      const id = n.info?.id ?? n.id
      const b = el("button", { type: "button", className: "pf-mx-head", title: n.info?.title ?? "" })
      b.dataset.select = n.id
      b.setAttribute("aria-pressed", "false")
      const tag = el("b", { textContent: n.col === "poster" ? "Poster" : id })
      b.append(tag, ...(scope === "row" ? [el("span", { textContent: n.info?.title ?? "" })] : []))
      const th = el("th", { scope }, [b])
      th.dataset.of = n.id
      if (n.info?.verdict && n.info.verdict !== "untested") th.className = `pf-v-${n.info.verdict}`
      if (scope === "col" && n.info?.verdict) b.append(el("small", { textContent: n.info.verdict.replace(/_/g, " ") }))
      return th
    }
    const flat = cols.flatMap((g) => g.items)
    const top = el("tr", { className: "pf-mx-groups" }, [el("td"), ...cols.map((g) => el("th", { scope: "colgroup", colSpan: g.items.length, textContent: g.label }))])
    const second = el("tr", { className: "pf-mx-cols" }, [el("td"), ...flat.map((n) => head(n, "col"))])
    const bodies = rows.map((g) =>
      el("tbody", {}, [
        el("tr", { className: "pf-mx-group" }, [el("th", { scope: "rowgroup", colSpan: flat.length + 1 }, [el("span", { textContent: g.label })])]),
        ...g.items.map((n) => {
          const tr = el("tr", {}, [head(n, "row")])
          tr.dataset.row = n.id
          for (const c of flat) {
            const how = relation(n.id, c.id)
            const td = el("td")
            td.dataset.of = c.id
            if (how) {
              const b = el("button", {
                type: "button",
                className: `pf-mx-${how}`,
                title: `${n.info?.id ?? n.id} and ${c.info?.id ?? c.id}: ${how === "direct" ? "joined by one line" : "joined through other records"}`,
              })
              b.dataset.pair = `${n.id} ${c.id}`
              b.setAttribute("aria-label", `${b.title}. Show the path`)
              td.append(b)
            }
            tr.append(td)
          }
          return tr
        }),
      ]),
    )
    const key = el("p", { className: "pf-mx-key" }, [
      el("span", { className: "pf-mx-direct" }),
      " one line on the map ",
      el("span", { className: "pf-mx-through" }),
      " through other records. Pick a square to see the path, a name to select it.",
    ])
    this.matrix.replaceChildren(key, el("table", {}, [el("thead", {}, [top, second]), ...bodies]))
    this.markSelected()
    this.filterMatrix()
  }

  placeMatrix() {
    const u = this.usable()
    Object.assign(this.matrix.style, { left: `${u.left}px`, top: `${u.top}px`, width: `${u.right - u.left}px`, maxHeight: `${u.bottom - u.top}px` })
  }

  bindMatrix() {
    this.matrix?.addEventListener("click", (e) => {
      const t = e.target instanceof Element ? e.target : undefined
      const pair = t?.closest("[data-pair]")?.dataset.pair
      if (pair) {
        this.selected = new Set(pair.split(" "))
        this.markSelected()
        return this.setView("focus", false)
      }
      const one = t?.closest("[data-select]")?.dataset.select
      if (one) this.toggle(one)
    })
    // The title of what the pointer crosses: the row is lit by CSS, the column here.
    this.matrix?.addEventListener("pointerover", (e) => {
      const of = e.target instanceof Element ? e.target.closest("td[data-of], thead th[data-of]")?.dataset.of : undefined
      for (const cell of this.matrix.querySelectorAll(".pf-mx-cross")) cell.classList.remove("pf-mx-cross")
      if (of) for (const cell of this.matrix.querySelectorAll(`[data-of="${CSS.escape(of)}"]`)) cell.classList.add("pf-mx-cross")
    })
  }

  filterMatrix() {
    for (const tr of this.matrix?.querySelectorAll("tr[data-row]") ?? []) tr.hidden = Boolean(this.matched) && !this.matched.has(tr.dataset.row)
    for (const body of this.matrix?.querySelectorAll("tbody") ?? []) body.hidden = !body.querySelector("tr[data-row]:not([hidden])")
  }

  // --- Positions, kept in this browser per study ------------------------------------------------------------------------------------------------
  /** The moves made to this arrangement of the whole map. Another window size may arrange it differently, and then they do not apply. */
  restore() {
    let saved
    try {
      saved = JSON.parse(localStorage.getItem(this.key) ?? "{}")
    } catch {
      return {}
    }
    if (saved?.sig !== this.sig) return {}
    return Object.fromEntries(Object.entries(saved.pos ?? {}).filter(([, pos]) => Array.isArray(pos) && Number.isFinite(pos[0]) && Number.isFinite(pos[1])))
  }

  save() {
    // A focus is laid out afresh each time, so moves made in it are not kept.
    if (!this.sig) return
    const moved = {}
    for (const n of this.nodes.values()) if (!n.gone && (n.x !== n.x0 || n.y !== n.y0)) moved[n.id] = [Math.round(n.x), Math.round(n.y)]
    try {
      if (Object.keys(moved).length > 0) localStorage.setItem(this.key, JSON.stringify({ sig: this.sig, pos: moved }))
      else localStorage.removeItem(this.key)
    } catch {
      // Storage may be blocked. The layout then lasts until the page is closed.
    }
    this.root.classList.toggle("pf-moved", Object.keys(moved).length > 0)
  }

  place(n) {
    n.el.setAttribute("transform", `translate(${n.x} ${n.y})`)
    this.mini?.move(n)
  }

  /** Puts every card back where the layout had it, with the cards gliding and the view following. */
  tidy() {
    const from = [...this.nodes.values()].map((n) => [n, n.x, n.y])
    const done = () => {
      for (const n of this.nodes.values()) {
        n.x = n.x0
        n.y = n.y0
        this.place(n)
      }
      this.drawEdges()
      this.mini?.frame()
      this.save()
    }
    this.fit(true, this.bounds(this.nodes.values(), true))
    cancelAnimationFrame(this.gliding)
    this.svg.classList.remove("pf-gliding")
    if (reduced() || from.every(([n, x, y]) => n.x0 === x && n.y0 === y)) return done()
    const start = performance.now()
    const step = (now) => {
      const t = Math.min(1, (now - start) / 420)
      const e = easeOut(t)
      for (const [n, x, y] of from) {
        n.x = x + (n.x0 - x) * e
        n.y = y + (n.y0 - y) * e
        this.place(n)
      }
      this.drawEdges()
      if (t < 1) requestAnimationFrame(step)
      else done()
    }
    requestAnimationFrame(step)
  }

  /** One ring around a card, drawn once, so the eye finds where the view went. */
  ping(id) {
    const el = this.nodes.get(id)?.el
    if (!el || reduced()) return
    el.classList.remove("pf-ping")
    void el.getBoundingClientRect()
    el.classList.add("pf-ping")
    setTimeout(() => el.classList.remove("pf-ping"), 1000)
  }

  /** The same rule as `edgePath` in src/derive/map.ts: out of the right side of the source, into the left side of the target; inside a column, the elbow of the outline or round the left side. */
  drawEdges(only) {
    for (const e of this.edges) {
      if (only && e.from !== only && e.to !== only) continue
      const a = this.nodes.get(e.from)
      const b = this.nodes.get(e.to)
      e.el.classList.toggle("pf-gone", Boolean(a.gone || b.gone))
      if (a.gone || b.gone) continue
      if (b.x < a.x + a.w && a.x < b.x + b.w) {
        const y = b.y + ENTRY
        const stem = a.x + STEM
        const elbow = e.tree && b.x >= stem + CORNER && y >= a.y + a.h + CORNER
        e.el.setAttribute("d", elbow ? `M${stem} ${a.y + a.h} V${y - CORNER} Q${stem} ${y} ${stem + CORNER} ${y} H${b.x}` : `M${a.x} ${a.y + ENTRY} H${Math.min(a.x, b.x) - STEM} V${y} H${b.x}`)
        continue
      }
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
    const lod = this.view.k < FAR ? "far" : this.view.k >= NEAR ? "near" : "mid"
    if (lod !== this.lod) {
      this.svg.classList.remove("pf-lod-far", "pf-lod-mid", "pf-lod-near")
      this.svg.classList.add(`pf-lod-${lod}`)
      this.lod = lod
    }
    this.mini?.update()
  }

  /** The part of the canvas that is not under a panel, in canvas pixels. */
  usable() {
    const c = this.canvas.getBoundingClientRect()
    const box = (sel) => this.root.querySelector(sel)?.getBoundingClientRect()
    const bar = box(".pf-map-bar")
    const side = box(".pf-map-side")
    const wide = c.width > 760
    const left = 16
    const top = bar ? bar.bottom - c.top + 8 : 16
    const right = c.width - (wide && side ? c.right - side.left + 16 : 16)
    // The zoom buttons stand in the bottom corner.
    const chosen = this.focusBar && !this.focusBar.hidden ? this.focusBar.getBoundingClientRect() : undefined
    const bottom = wide || !side ? Math.min(c.height - 68, chosen ? chosen.top - c.top - 8 : Infinity) : side.top - c.top - 12
    return { left, top, right: Math.max(right, left + 120), bottom: Math.max(bottom, top + 120) }
  }

  /** The box around some nodes: where they are now, or (`home`) where the layout puts them. */
  bounds(nodes = this.nodes.values(), home = false) {
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (const n of nodes) {
      if (n.gone) continue
      const x = home ? n.x0 : n.x
      const y = home ? n.y0 : n.y
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x + n.w)
      y1 = Math.max(y1, y + n.h)
      // The frame of a paper or a poster stands round its cards.
      if (n.group) x1 = Math.max(x1, x + n.w + 14)
    }
    // The column names stand above the first cards.
    return { x0, y0: Math.min(y0, HEAD_TOP), x1, y1 }
  }

  fit(animate = true, b = this.bounds(), least = MIN_ZOOM) {
    const u = this.usable()
    if (!Number.isFinite(b.x0)) return
    // Compact cards may be shown larger than drawn, so a large screen is used.
    const most = this.form === "tile" ? 1.6 : 1
    let k = clamp(Math.min((u.right - u.left - 2 * PAD) / (b.x1 - b.x0), (u.bottom - u.top - 2 * PAD) / (b.y1 - b.y0), most), MIN_ZOOM, MAX_ZOOM)
    // Held at the least zoom, the view starts at the top left of the study instead of its middle.
    const held = k < least
    if (held) k = least
    const tx = held ? u.left + PAD - b.x0 * k : (u.left + u.right) / 2 - ((b.x0 + b.x1) / 2) * k
    const ty = held ? u.top + PAD - b.y0 * k : (u.top + u.bottom) / 2 - ((b.y0 + b.y1) / 2) * k
    this.mini?.frame({ k, tx, ty })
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

  /** Moves the view to `target`; eased out fast and long, unless the visitor prefers reduced motion. */
  go(target, animate) {
    cancelAnimationFrame(this.frame)
    if (!animate || reduced()) {
      this.view = target
      this.apply()
      return
    }
    const from = { ...this.view }
    const start = performance.now()
    const step = (now) => {
      const t = Math.min(1, (now - start) / 380)
      const e = easeOut(t)
      this.view = { k: from.k + (target.k - from.k) * e, tx: from.tx + (target.tx - from.tx) * e, ty: from.ty + (target.ty - from.ty) * e }
      this.apply()
      if (t < 1) this.frame = requestAnimationFrame(step)
    }
    this.frame = requestAnimationFrame(step)
  }

  /** Brings a node to the middle of the free area, at a readable zoom. */
  centreOn(id) {
    const n = this.nodes.get(id)
    if (!n || n.gone) return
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
  /**
   * Lights what the cards read from and what reads them, in two strengths: the lines that touch a card itself (`pf-near`, and the cards at their other end)
   * and the rest of the lineage. A paper or a poster draws on so much that its lines show only where they touch the card.
   */
  light(ids) {
    const lit = new Set()
    const lines = new Set()
    for (const id of ids) {
      const up = pfViews.upstream(this.edges, id)
      const down = pfViews.downstream(this.edges, id)
      for (const x of [...up, ...down]) lit.add(x)
      for (const e of this.edges) if ((up.has(e.from) && up.has(e.to)) || (down.has(e.from) && down.has(e.to))) lines.add(e)
    }
    const at = new Set(ids)
    const close = new Set(ids)
    this.svg.classList.add("pf-lit")
    for (const e of this.edges) {
      const near = at.has(e.from) || at.has(e.to)
      const hot = lines.has(e) && (near || (e.rel !== "paper" && e.rel !== "poster"))
      e.el.classList.toggle("pf-hot", hot)
      e.el.classList.toggle("pf-near", hot && near)
      if (hot && near) close.add(e.from).add(e.to)
    }
    for (const [id, n] of this.nodes) {
      n.el.classList.toggle("pf-hot", lit.has(id))
      n.el.classList.toggle("pf-near", close.has(id))
    }
  }

  clear() {
    this.svg.classList.remove("pf-lit")
    for (const n of this.nodes.values()) n.el.classList.remove("pf-hot", "pf-near")
    for (const e of this.edges) e.el.classList.remove("pf-hot", "pf-near")
  }

  /** Shows a node, or the selection, or nothing. In a focus everything on screen is the lineage already, so only the pointer lights a part of it. */
  show(id) {
    const last = [...this.selected].pop()
    const shown = id ?? last
    if (id) this.light([id])
    else if (this.selected.size && this.mode !== "focus") this.light([...this.selected])
    else this.clear()
    if (shown) {
      // The panel of a card does not change, so it is not rebuilt when the pointer or the focus leaves another card: a press on a button in it would be lost.
      if (this.shown !== shown) this.inspect(this.nodes.get(shown)?.info)
    } else {
      this.inspector.innerHTML = this.hint
      this.shown = undefined
    }
  }

  /** Adds a card to the selection, or takes it out. */
  toggle(id) {
    if (!this.selected.delete(id)) this.selected.add(id)
    this.reselect()
  }

  /** Selects one card, or none. */
  pin(id) {
    this.selected = new Set(id ? [id] : [])
    this.reselect()
  }

  reselect() {
    // A focus on nothing would be an empty page: letting go of the last card goes back to the whole map.
    if (this.mode === "focus" && this.selected.size === 0) return this.setView("all")
    this.markSelected()
    if (this.mode === "focus") this.refresh()
    else {
      this.renderFocusBar()
      if (this.mode === "matrix") this.placeMatrix()
    }
    this.show()
    this.remember()
  }

  markSelected() {
    for (const n of this.nodes.values()) n.el.classList.toggle("pf-pinned", this.selected.has(n.id))
    for (const cell of this.matrix?.querySelectorAll("[data-of]") ?? []) cell.classList.toggle("pf-mx-on", this.selected.has(cell.dataset.of))
    for (const tr of this.matrix?.querySelectorAll("tr[data-row]") ?? []) tr.classList.toggle("pf-mx-on", this.selected.has(tr.dataset.row))
    for (const b of this.matrix?.querySelectorAll("[data-select]") ?? []) b.setAttribute("aria-pressed", String(this.selected.has(b.dataset.select)))
  }

  inspect(info) {
    if (!info) return
    const fresh = this.shown !== info.id
    this.shown = info.id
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
      b.className = `pf-badge pf-${String(name)
        .replace(/[^a-z0-9_-]+/gi, "-")
        .toLowerCase()}`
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
    if (info.text) add("p", "pf-ins-text", info.text)
    if (info.approach) add("p", "pf-ins-text", `Approach: ${info.approach}`)
    const facts = [
      ...(info.counts ? [{ label: "Downstream", value: `${plural(info.counts.questions, "question")} · ${info.counts.data} data · ${plural(info.counts.products, "product")}` }] : []),
      ...(info.facts ?? []),
    ]
    if (facts.length) {
      const dl = document.createElement("dl")
      dl.className = "pf-ins-facts"
      for (const f of facts) {
        const dt = document.createElement("dt")
        dt.textContent = f.label
        const dd = document.createElement("dd")
        dd.textContent = f.value
        dl.append(dt, dd)
      }
      box.append(dl)
    }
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
    const rels = [
      ["Comes from", info.up],
      ["Feeds into", info.down],
    ].filter(([, ids]) => ids?.length)
    if (rels.length) {
      const dl = document.createElement("dl")
      dl.className = "pf-ins-rels"
      for (const [label, ids] of rels) {
        const dt = document.createElement("dt")
        dt.textContent = label
        const dd = document.createElement("dd")
        for (const id of ids.slice(0, 12)) {
          const b = document.createElement("button")
          b.type = "button"
          b.className = "pf-rel"
          b.dataset.focus = id
          const strong = document.createElement("b")
          strong.textContent = id
          b.append(strong, this.nodes.get(id)?.info?.title ?? "")
          dd.append(b)
        }
        if (ids.length > 12) {
          const more = document.createElement("span")
          more.className = "pf-ins-info"
          more.textContent = `+${ids.length - 12} more`
          dd.append(more)
        }
        dl.append(dt, dd)
      }
      box.append(dl)
    }
    const open = document.createElement("a")
    open.className = "pf-open pf-ins-open"
    open.href = info.href
    open.target = "_blank"
    open.rel = "noopener"
    open.textContent = "Open in a new tab"
    box.append(open)
    if (fresh && !reduced())
      box.animate(
        [
          { opacity: 0, transform: "translateY(5px)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 220, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
      )
  }

  // --- Walking along the lines ------------------------------------------------------------------------------------------------------------------
  /** The card an arrow key leads to from `n`: right and left follow the lines (to what reads it, from what it reads), up and down stay in the column. */
  neighbour(n, key) {
    if (!n) return
    const middle = (m) => m.y + m.h / 2
    let pool
    if (key === "ArrowRight" || key === "ArrowLeft") {
      const side = key === "ArrowRight" ? "from" : "to"
      const other = key === "ArrowRight" ? "to" : "from"
      pool = this.edges
        .filter((e) => e[side] === n.id)
        .map((e) => this.nodes.get(e[other]))
        .filter((m) => !m.gone)
      return nearest(pool, (m) => Math.abs(middle(m) - middle(n)))
    }
    // Up and down follow the order of the column, which may go on in a second one beside it.
    const down = key === "ArrowDown"
    pool = [...this.nodes.values()].filter((m) => m.col === n.col && !m.gone && (down ? m.order > n.order : m.order < n.order))
    return nearest(pool, (m) => Math.abs(m.order - n.order))
  }

  // --- Find -------------------------------------------------------------------------------------------------------------------------------------
  /** Search over what the cards say (ids, titles, verdicts, next skills, gaps), and filters for what needs work. Nothing is changed: cards that do not match only fade. */
  bindFind() {
    const box = this.root.querySelector(".pf-find")
    const input = box?.querySelector(".pf-find-input")
    if (!box || !input) return
    this.f = { box, input, list: box.querySelector(".pf-find-list"), count: box.querySelector(".pf-find-count"), clear: box.querySelector(".pf-find-clear") }
    const { list, clear } = this.f

    input.addEventListener("input", () => {
      this.query = input.value
      this.active = -1
      this.applyFind()
    })
    input.addEventListener("focus", () => this.renderList())
    input.addEventListener("blur", () => this.closeList())
    input.addEventListener("keydown", (e) => {
      const open = !list.hidden
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!open) this.renderList()
        const n = Math.min(this.results.length, LIST_MAX)
        if (n === 0) return
        this.active = ((this.active + 1 + (e.key === "ArrowDown" ? 1 : -1) + n + 1) % (n + 1)) - 1
        this.markActive()
      } else if (e.key === "Enter") {
        const hit = this.results[this.active]
        if (open && hit) this.pick(hit.id)
        else if (this.matched?.size && this.mode !== "matrix") {
          this.closeList()
          this.fit(true, this.bounds([...this.nodes.values()].filter((n) => this.matched.has(n.id))))
        }
      } else if (e.key === "Escape") {
        if (open) this.closeList()
        else if (this.query || this.filters.size) this.clearFind()
        else input.blur()
      } else return
      e.preventDefault()
    })
    // A press on the list must not take the focus from the box, or the list would close before the click arrives.
    list.addEventListener("mousedown", (e) => e.preventDefault())
    list.addEventListener("click", (e) => {
      const id = e.target instanceof Element ? e.target.closest("[data-pick]")?.dataset.pick : undefined
      if (id) this.pick(id)
    })
    clear.addEventListener("click", () => {
      this.clearFind()
      input.focus()
    })
    box.querySelector(".pf-chips")?.addEventListener("click", (e) => {
      const chip = e.target instanceof Element ? e.target.closest("[data-filter]") : null
      if (!chip) return
      const key = chip.dataset.filter
      if (this.filters.has(key)) this.filters.delete(key)
      else this.filters.add(key)
      chip.setAttribute("aria-pressed", String(this.filters.has(key)))
      this.applyFind()
    })

    document.addEventListener("keydown", (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
      const typing = e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]")
      if (typing) return
      if (e.key === "f" || e.key === "F") {
        input.focus()
        input.select()
        e.preventDefault()
      } else if (e.key === "Escape") {
        if (this.selected.size) this.pin(undefined)
        else if (this.query || this.filters.size) this.clearFind()
      }
    })
  }

  tokens() {
    return this.query.toLowerCase().split(/\s+/).filter(Boolean)
  }

  applyFind() {
    const tokens = this.tokens()
    const on = tokens.length > 0 || this.filters.size > 0
    const { box, input, count, clear } = this.f
    this.svg.classList.toggle("pf-finding", on)
    box.classList.toggle("pf-on", on)
    clear.hidden = !on
    this.matched = on ? new Set() : undefined
    for (const n of this.nodes.values()) {
      const hit = on && tokens.every((t) => n.hay.includes(t)) && [...this.filters].every((f) => FILTERS[f]?.(n.info))
      if (hit) this.matched.add(n.id)
      n.el.classList.toggle("pf-match", hit)
      n.el.classList.toggle("pf-miss", on && !hit)
    }
    for (const e of this.edges) e.el.classList.toggle("pf-miss", on && !(this.matched.has(e.from) && this.matched.has(e.to)))
    const rank = (n) =>
      tokens[0] && n.id.toLowerCase().startsWith(tokens[0]) ? 0 : tokens[0] && n.id.toLowerCase().includes(tokens[0]) ? 1 : tokens[0] && n.info?.title.toLowerCase().includes(tokens[0]) ? 2 : 3
    this.results = on ? [...this.nodes.values()].filter((n) => this.matched.has(n.id)).sort((a, b) => rank(a) - rank(b)) : []
    count.textContent = on ? (this.matched.size === 0 ? "No match" : `${this.matched.size} of ${this.nodes.size}`) : ""
    input.setAttribute("aria-expanded", "false")
    this.mini?.mark(this.matched)
    this.filterMatrix()
    this.offerFocus()
    this.renderList()
  }

  /** What the search found can be taken as the selection and looked at alone. */
  offerFocus() {
    let button = this.f.box.querySelector(".pf-find-focus")
    if (!button) {
      button = Object.assign(document.createElement("button"), { type: "button", className: "pf-fchip pf-find-focus" })
      button.addEventListener("click", () => {
        this.selected = new Set(this.matched)
        this.clearFind()
        this.markSelected()
        this.setView("focus")
      })
      this.f.box.querySelector(".pf-chips").append(button)
    }
    button.hidden = !this.matched?.size
    button.textContent = `Focus on ${this.matched?.size === 1 ? "this match" : `these ${this.matched?.size ?? 0}`}`
  }

  clearFind() {
    this.query = ""
    this.filters.clear()
    this.f.input.value = ""
    for (const chip of this.f.box.querySelectorAll("[data-filter]")) chip.setAttribute("aria-pressed", "false")
    this.applyFind()
  }

  renderList() {
    const { input, list } = this.f ?? {}
    if (!list) return
    const tokens = this.tokens()
    if (document.activeElement !== input || tokens.length === 0) return this.closeList()
    list.replaceChildren()
    this.results.slice(0, LIST_MAX).forEach((n, i) => {
      const li = document.createElement("li")
      li.id = `pf-opt-${i}`
      li.setAttribute("role", "option")
      li.dataset.pick = n.id
      const id = document.createElement("span")
      id.className = "pf-r-id"
      marked(id, n.id, tokens)
      const title = document.createElement("span")
      title.className = "pf-r-title"
      marked(title, n.info?.title ?? "", tokens)
      const kind = document.createElement("span")
      kind.className = "pf-r-kind"
      kind.textContent = n.info?.kind ?? ""
      li.append(id, title, kind)
      // When the id and the title do not show why it matched, say what did.
      const text = `${n.id} ${n.info?.title ?? ""}`.toLowerCase()
      if (!tokens.every((t) => text.includes(t))) {
        const score = (f) => tokens.filter((t) => f.toLowerCase().includes(t)).length
        const field = n.fields.reduce((best, f) => (score(f) > score(best) ? f : best), "")
        const why = document.createElement("span")
        why.className = "pf-r-why"
        marked(why, field.length > 90 ? `${field.slice(0, 89)}…` : field, tokens)
        li.append(why)
      }
      list.append(li)
    })
    const rest = this.results.length - LIST_MAX
    if (this.results.length === 0 || rest > 0) {
      const li = document.createElement("li")
      li.className = "pf-find-empty"
      li.setAttribute("role", "presentation")
      li.textContent = this.results.length === 0 ? "No record matches." : `${rest} more. Press Enter to bring all of them into view.`
      list.append(li)
    }
    list.hidden = false
    input.setAttribute("aria-expanded", "true")
    this.markActive()
  }

  closeList() {
    if (!this.f) return
    this.f.list.hidden = true
    this.f.input.setAttribute("aria-expanded", "false")
    this.f.input.removeAttribute("aria-activedescendant")
  }

  markActive() {
    const { input, list } = this.f
    list.querySelectorAll("[role=option]").forEach((li, i) => li.setAttribute("aria-selected", String(i === this.active)))
    const on = list.querySelector(`#pf-opt-${this.active}`)
    if (on) {
      input.setAttribute("aria-activedescendant", on.id)
      on.scrollIntoView({ block: "nearest" })
    } else input.removeAttribute("aria-activedescendant")
  }

  pick(id) {
    this.closeList()
    this.locate(id)
  }

  /** Selects a card and brings it into view, in whatever view is open. */
  locate(id) {
    this.pin(id)
    if (this.mode === "matrix") this.matrix.querySelector(`tr[data-row="${CSS.escape(id)}"], thead th[data-of="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "center", inline: "center" })
    else if (this.mode === "all") this.centreOn(id)
    this.ping(id)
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
        if (d.n) {
          d.n.el.classList.add("pf-grabbed")
          d.n.el.parentNode.append(d.n.el) // the node being moved is drawn above the others
        }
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
        if (d.n) {
          this.mini?.frame()
          this.save()
        }
      } else if (!d.n && this.selected.size && this.mode !== "focus") this.pin(undefined)
    }
    svg.addEventListener("pointerup", end)
    svg.addEventListener("pointercancel", end)
    // A drag that ends over a node must not open it.
    svg.addEventListener(
      "click",
      (e) => {
        // Shift-click pins a card, so what it comes from and feeds into stays in the panel; a plain click opens it.
        const card = e.shiftKey && e.target instanceof Element ? e.target.closest(".pf-node") : null
        if (card) this.toggle(card.dataset.id)
        if (!this.suppress && !card) return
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
      const card = e.target instanceof Element ? e.target.closest(".pf-node") : null
      if (card && e.key === " ") {
        this.toggle(card.dataset.id)
        e.preventDefault()
        return
      }
      if (card && e.key.startsWith("Arrow")) {
        const next = this.neighbour(this.nodes.get(card.dataset.id), e.key)
        if (next) {
          next.el.focus()
          e.preventDefault()
        }
        return
      }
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
      else if (act === "reset") this.tidy()
    })

    root.querySelector(".pf-map-side")?.addEventListener("click", (e) => {
      const t = e.target instanceof Element ? e.target : undefined
      const locate = t?.closest("[data-focus]")
      if (locate) this.locate(locate.dataset.focus)
      const toggle = t?.closest(".pf-side-toggle")
      if (toggle) {
        this.collapse(toggle.getAttribute("aria-expanded") === "true")
        this.refresh()
      }
    })
  }
}

const LIST_MAX = 8
const CHIPS_MAX = 8
// Free room kept round the cards when a view is fitted.
const PAD = 16
const PHONE_ZOOM = 0.6
const HEAD_TOP = 18
// Cards of a view arrive column after column, left to right.
const COLUMN_ORDER = ["source", "innovation", "hypothesis", "question", "dataset", "product", "section", "paper", "paper_section", "poster"]
const FILTERS = {
  gaps: (i) => i.gaps.length > 0,
  stale: (i) => Boolean(i.stale),
  progress: (i) => i.kind === "Hypothesis" && Boolean(i.stage) && !i.stage.done,
}

/** Everything a card says, one string for each thing, so a search word can hit an id, a title, a verdict, a next skill or a gap. */
function fieldsOf(info) {
  if (!info) return []
  const parts = [
    info.id,
    info.title,
    info.kind,
    info.verdict?.replace(/_/g, " "),
    info.info,
    info.text,
    info.approach,
    info.stage?.name,
    info.stage?.skill,
    info.stage?.reason,
    info.stale ? "stale" : "",
    info.gaps?.length ? "gap gaps" : "",
  ]
  for (const f of info.facts ?? []) parts.push(f.label, f.value)
  for (const g of info.gaps ?? []) parts.push(g.label, g.detail)
  return parts.filter(Boolean)
}

/** Writes `text` into `el`, with the parts that a search word hit in a `mark`. */
function marked(el, text, tokens) {
  const lower = text.toLowerCase()
  const hit = Array.from({ length: text.length }, () => false)
  for (const t of tokens) for (let at = lower.indexOf(t); at >= 0; at = lower.indexOf(t, at + t.length)) hit.fill(true, at, at + t.length)
  let i = 0
  while (i < text.length) {
    let j = i
    while (j < text.length && hit[j] === hit[i]) j++
    if (hit[i]) {
      const m = document.createElement("mark")
      m.textContent = text.slice(i, j)
      el.append(m)
    } else el.append(text.slice(i, j))
    i = j
  }
}

function nearest(items, distance) {
  let best
  for (const item of items) if (item && (!best || distance(item) < distance(best))) best = item
  return best
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`

/** The whole study in a corner: one box a card, tinted by verdict or by gap, and the part in view. Click or drag on it to move the view. */
class Minimap {
  constructor(map) {
    this.map = map
    const ns = "http://www.w3.org/2000/svg"
    this.el = document.createElement("div")
    this.el.className = "pf-minimap"
    this.el.setAttribute("aria-hidden", "true")
    this.svg = document.createElementNS(ns, "svg")
    this.rects = new Map()
    for (const n of map.nodes.values()) {
      const r = document.createElementNS(ns, "rect")
      const tone = n.info?.tone
      r.setAttribute("class", ["pf-mm-node", n.info?.verdict ? `pf-v-${n.info.verdict}` : "", tone === "warn" ? "pf-mm-warn" : "", tone === "bad" ? "pf-mm-bad" : ""].filter(Boolean).join(" "))
      r.setAttribute("width", n.w)
      r.setAttribute("height", n.h)
      r.setAttribute("rx", 8)
      this.svg.append(r)
      this.rects.set(n.id, r)
    }
    this.view = document.createElementNS(ns, "rect")
    this.view.setAttribute("class", "pf-mm-view")
    this.svg.append(this.view)
    this.el.append(this.svg)
    map.canvas.append(this.el)
    let dragging = false
    const at = (e) => {
      const m = this.svg.getScreenCTM()
      return m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()) : undefined
    }
    const to = (e, animate) => {
      const p = at(e)
      if (!p) return
      const u = map.usable()
      const k = map.view.k
      map.go({ k, tx: (u.left + u.right) / 2 - p.x * k, ty: (u.top + u.bottom) / 2 - p.y * k }, animate)
    }
    this.el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return
      dragging = true
      this.el.setPointerCapture(e.pointerId)
      to(e, true)
    })
    this.el.addEventListener("pointermove", (e) => dragging && to(e, false))
    const end = () => (dragging = false)
    this.el.addEventListener("pointerup", end)
    this.el.addEventListener("pointercancel", end)
    this.frame()
  }

  /** Fits the picture to where the cards are, and to the part of the world the view shows (or will show, for a `view` that is on its way). */
  frame(view = this.map.view) {
    const b = this.map.bounds()
    if (!Number.isFinite(b.x0)) return
    const c = this.map.canvas.getBoundingClientRect()
    const x0 = Math.min(b.x0, -view.tx / view.k)
    const y0 = Math.min(b.y0, -view.ty / view.k)
    const x1 = Math.max(b.x1, (c.width - view.tx) / view.k)
    const y1 = Math.max(b.y1, (c.height - view.ty) / view.k)
    const pad = 0.04 * Math.max(x1 - x0, y1 - y0)
    this.svg.setAttribute("viewBox", `${x0 - pad} ${y0 - pad} ${x1 - x0 + 2 * pad} ${y1 - y0 + 2 * pad}`)
    for (const n of this.map.nodes.values()) this.move(n)
    this.update()
  }

  move(n) {
    const r = this.rects.get(n.id)
    r?.setAttribute("x", n.x)
    r?.setAttribute("y", n.y)
    r?.setAttribute("width", n.w)
    r?.setAttribute("height", n.h)
  }

  /** Only the cards of the view. */
  shown() {
    for (const n of this.map.nodes.values()) this.rects.get(n.id)?.classList.toggle("pf-gone", Boolean(n.gone))
  }

  update() {
    const { k, tx, ty } = this.map.view
    const c = this.map.canvas.getBoundingClientRect()
    this.view.setAttribute("x", -tx / k)
    this.view.setAttribute("y", -ty / k)
    this.view.setAttribute("width", c.width / k)
    this.view.setAttribute("height", c.height / k)
    // When every card of the view is on screen there is nothing to find one's way to.
    const b = this.map.bounds()
    this.el.hidden = b.x0 * k + tx >= 0 && b.y0 * k + ty >= 0 && b.x1 * k + tx <= c.width && b.y1 * k + ty <= c.height
  }

  /** While a search is on, the cards that do not match fade here too. */
  mark(matched) {
    for (const [id, r] of this.rects) r.classList.toggle("pf-mm-miss", Boolean(matched) && !matched.has(id))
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
