// What the views of the study map (public/map.js) are made from: where the cards of a view stand, which cards belong to a focus, and the table of correspondences.
// Loaded before map.js. No dependencies; everything is read from the cards and lines the map already carries, and nothing is changed or judged.
;(() => {
  const COLUMNS = ["source", "innovation", "hypothesis", "question", "dataset", "product", "section"]
  // TILE as in src/derive/map.ts.
  const TILE = { w: 184, h: 42, hypothesisH: 82 }
  const FORMS = {
    full: { gapX: 60, gapY: 16, sub: 22, indent: 22, dock: 120 },
    tile: { gapX: 44, gapY: 8, sub: 14, indent: 10, dock: 64 },
  }
  const TOP = 52
  const MARGIN = 40
  const DOCK_PAD = 14
  const DOCK_LABEL = 34
  const DOCK_BETWEEN = 20
  // From this scale on a full card reads well; below it the compact face reads larger.
  const READABLE = 0.85

  const sizeOf = (card, form) => (form === "full" ? { w: card.w, h: card.h } : { w: TILE.w, h: card.col === "hypothesis" ? TILE.hypothesisH : TILE.h })

  /** One placing of the cards, with at most `rows` of them one under the other in a column; a longer column goes on in another one beside it. */
  function place(cards, form, rows) {
    const f = FORMS[form]
    const pos = new Map()
    const cols = []
    const frames = []
    const blocks = []
    for (const col of COLUMNS) {
      const list = cards.filter((c) => c.col === col)
      if (list.length === 0) continue
      const n = Math.ceil(list.length / rows)
      const per = Math.ceil(list.length / n)
      // A card derived from another stands a step in. A full card gives up the width of the step; a compact one keeps its width, so the column grows by it.
      const deepest = Math.max(...list.map((c) => c.depth))
      const width = form === "full" ? Math.max(...list.map((c) => c.w + c.depth * f.indent)) : TILE.w + deepest * f.indent
      const parts = []
      for (let i = 0; i < n; i++) parts.push(list.slice(i * per, (i + 1) * per))
      const heights = parts.map((part) => part.reduce((sum, c) => sum + sizeOf(c, form).h, 0) + (part.length - 1) * f.gapY)
      blocks.push({ col, parts, width, w: n * width + (n - 1) * f.sub, h: Math.max(...heights) })
    }
    const tallest = Math.max(0, ...blocks.map((b) => b.h))
    let x = MARGIN
    for (const block of blocks) {
      cols.push({ col: block.col, x })
      block.parts.forEach((part, i) => {
        let y = TOP + (tallest - block.h) / 2
        for (const card of part) {
          const size = sizeOf(card, form)
          const indent = card.depth * f.indent
          pos.set(card.id, { x: x + i * (block.width + f.sub) + indent, y, w: size.w, h: size.h })
          y += size.h + f.gapY
        }
      })
      x += block.w + f.gapX
    }
    let width = x - f.gapX + MARGIN
    let height = TOP + tallest + MARGIN

    // Papers and posters: a framed block after the last column, one frame each.
    const groups = [...new Set(cards.filter((c) => c.group).map((c) => c.group))]
    if (groups.length > 0) {
      const frameX = blocks.length > 0 ? width - MARGIN + f.dock : MARGIN
      const w = Math.max(...cards.filter((c) => c.group).map((c) => sizeOf(c, form).w))
      let y = TOP - 16
      for (const group of groups) {
        let top = y + DOCK_LABEL
        for (const card of cards.filter((c) => c.group === group)) {
          const size = sizeOf(card, form)
          pos.set(card.id, { x: frameX + DOCK_PAD, y: top, w, h: size.h })
          top += size.h + (card.col === "paper" ? f.gapY + 6 : 6)
        }
        const h = top - 6 + DOCK_PAD - y
        frames.push({ group, x: frameX, y, w: w + 2 * DOCK_PAD, h })
        y += h + DOCK_BETWEEN
      }
      width = frameX + w + 2 * DOCK_PAD + MARGIN
      height = Math.max(height, y - DOCK_BETWEEN + MARGIN)
    }
    return { pos, cols, frames, width, height, form, rows }
  }

  /** The placing of one form that shows largest in an area. Columns are split only when that makes the cards noticeably larger. */
  function largest(cards, form, area) {
    const longest = Math.max(1, ...COLUMNS.map((col) => cards.filter((c) => c.col === col).length))
    let best
    for (let rows = longest; rows >= Math.min(longest, 6); rows--) {
      const r = place(cards, form, rows)
      r.k = Math.min(area.w / r.width, area.h / r.height)
      if (!best || r.k > best.k * 1.03) best = r
    }
    return best
  }

  /**
   * Where the cards of a view stand in an area of `area.w` by `area.h` pixels. `cards` are in the order of the map (the outline order of each column);
   * full cards when they read well at the scale that shows them all, compact ones otherwise.
   */
  function arrange(cards, area) {
    const full = largest(cards, "full", area)
    if (full.k >= READABLE) return full
    const tile = largest(cards, "tile", area)
    return tile.k * 11 > full.k * 12 ? tile : full
  }

  /** Everything the lines lead to from a card, itself included: `from`/`to` walks downstream, `to`/`from` upstream. */
  function walk(edges, start, key, other) {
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
  const downstream = (edges, id) => walk(edges, id, "from", "to")
  const upstream = (edges, id) => walk(edges, id, "to", "from")

  /**
   * The cards a focus shows. Two cards that one leads to the other give the paths between them (`path` says from which to which);
   * anything else gives what each selected card reads from and what reads it.
   */
  function focusSet(edges, selected) {
    if (selected.length === 2) {
      for (const [a, b] of [selected, [...selected].reverse()]) {
        const down = downstream(edges, a)
        if (!down.has(b)) continue
        const up = upstream(edges, b)
        return { ids: new Set([...down].filter((id) => up.has(id))), path: [a, b] }
      }
    }
    const ids = new Set()
    for (const id of selected) for (const set of [upstream(edges, id), downstream(edges, id)]) for (const x of set) ids.add(x)
    return { ids }
  }

  const ROWS = [
    ["source", "Sources"],
    ["innovation", "Innovations"],
    ["question", "Questions"],
    ["dataset", "Data"],
    ["product", "Products"],
  ]
  const HEADS = [
    ["hypothesis", "Hypotheses"],
    ["section", "Report"],
    ["paper_section", "Paper"],
    ["poster", "Poster"],
  ]

  /** The records as rows against what gathers them as columns. A cell is `direct` when one line of the map joins the two, `through` when other records lie between them. */
  function correspondences(nodes, edges) {
    const reach = new Map(nodes.map((n) => [n.id, { down: downstream(edges, n.id), up: upstream(edges, n.id) }]))
    const joined = new Set(edges.flatMap((e) => [`${e.from}\0${e.to}`, `${e.to}\0${e.from}`]))
    const cols = HEADS.map(([col, label]) => ({ col, label, items: nodes.filter((n) => n.col === col) })).filter((g) => g.items.length > 0)
    const rows = ROWS.map(([col, label]) => ({ col, label, items: nodes.filter((n) => n.col === col) })).filter((g) => g.items.length > 0)
    const relation = (row, col) => (joined.has(`${row}\0${col}`) ? "direct" : reach.get(row).down.has(col) || reach.get(row).up.has(col) ? "through" : "")
    return { cols, rows, relation }
  }

  globalThis.pfViews = { arrange, place, focusSet, correspondences, upstream, downstream }
})()
