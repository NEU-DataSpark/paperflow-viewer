// Draws the charts of the pages with Chart.js (loaded before this script as the global `Chart`, from /vendor/chart.umd.js).
// Each `.pf-chartjs` element carries, in `data-chart`, a chart as the product declares it (or a default the viewer chose) and the recorded cells of
// the columns it names. Values are read as they are recorded: a mark sits where its cell says, an interval spans the recorded low and high, and a
// reference line sits at the recorded value. Nothing is computed beyond placing marks, and nothing is written back.

;(() => {
  const PALETTE = 6
  const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches
  const charts = new Map()

  // Chart.js cannot read every CSS colour (the theme uses OKLCH), so a colour is painted once on a pixel and read back as RGB.
  const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
  function rgb(cssColor, alpha = 1) {
    probe.clearRect(0, 0, 1, 1)
    probe.fillStyle = "#000"
    probe.fillStyle = cssColor
    probe.fillRect(0, 0, 1, 1)
    const [r, g, b] = probe.getImageData(0, 0, 1, 1).data
    return `rgba(${r}, ${g}, ${b}, ${alpha})`
  }
  function theme(el) {
    const style = getComputedStyle(el)
    const token = (name, fallback) => style.getPropertyValue(name).trim() || fallback
    return {
      series: Array.from({ length: PALETTE }, (_, i) => token(`--pf-chart-${i + 1}`, "#4a7fd4")),
      ink: token("--sl-color-text", "#888"),
      muted: token("--sl-color-gray-3", "#888"),
      grid: token("--sl-color-hairline", "rgba(128,128,128,0.25)"),
      reference: token("--pf-chart-ref", "#c33"),
    }
  }

  const num = (text) => (text === undefined || String(text).trim() === "" ? null : Number(text))
  // A value in the display format of its column: "0.0%" shows a ratio as a percentage, "0.00" fixes the decimals. Other formats show the value as is.
  function formatted(data, name, value) {
    const format = data.columns.find((c) => c.name === name)?.format
    if (value === null || value === undefined || !format || !Number.isFinite(Number(value))) return value
    const decimals = (format.split(".")[1] ?? "").replace(/[^0]/g, "").length
    return format.endsWith("%") ? `${(Number(value) * 100).toFixed(decimals)}%` : Number(value).toFixed(decimals)
  }
  // The unit for an axis title; none when the format already shows it (a ratio shown as a percentage).
  const shownUnit = (data, name) => (data.columns.find((c) => c.name === name)?.format?.endsWith("%") ? undefined : unitOf(data, name))
  const unitOf = (data, name) => data.columns.find((c) => c.name === name)?.unit
  const labelOf = (data, name, given) => given ?? data.columns.find((c) => c.name === name)?.label ?? name

  // Rows split by the series column (one group when there is none), in the order the values first appear.
  function groups(data) {
    const by = data.spec.series
    if (!by) return [{ name: undefined, rows: data.rows }]
    const out = new Map()
    for (const row of data.rows) {
      const k = row[by]
      if (!out.has(k)) out.set(k, [])
      out.get(k).push(row)
    }
    return [...out].map(([name, rows]) => ({ name, rows }))
  }

  // Whiskers for an interval on a bar or a point, and the band of a line, are drawn by this plugin from the recorded low and high.
  const intervals = {
    id: "pfIntervals",
    afterDatasetsDraw(chart) {
      const { ctx } = chart
      chart.data.datasets.forEach((ds, i) => {
        if (!ds.pfInterval || ds.pfBand || !chart.isDatasetVisible(i)) return
        const meta = chart.getDatasetMeta(i)
        const scale = chart.scales[ds.yAxisID ?? "y"]
        ctx.save()
        ctx.strokeStyle = ds.borderColor
        ctx.lineWidth = 1.5
        meta.data.forEach((el, j) => {
          const iv = ds.pfInterval[j]
          if (!iv || iv[0] === null || iv[1] === null) return
          const x = el.x
          const y0 = scale.getPixelForValue(iv[0])
          const y1 = scale.getPixelForValue(iv[1])
          ctx.beginPath()
          ctx.moveTo(x, y0)
          ctx.lineTo(x, y1)
          ctx.moveTo(x - 4, y0)
          ctx.lineTo(x + 4, y0)
          ctx.moveTo(x - 4, y1)
          ctx.lineTo(x + 4, y1)
          ctx.stroke()
        })
        ctx.restore()
      })
    },
  }

  // Lines at recorded values, such as the threshold of a decision rule, with their label.
  const references = {
    id: "pfReferences",
    afterDraw(chart) {
      const refs = chart.options.plugins.pfReferences?.lines ?? []
      const { ctx, chartArea: area } = chart
      for (const ref of refs) {
        const scale = chart.scales[ref.axis]
        if (!scale) continue
        const at = scale.getPixelForValue(ref.value)
        const inside = ref.axis === "x" ? at >= area.left && at <= area.right : at >= area.top && at <= area.bottom
        if (!inside) continue
        ctx.save()
        ctx.strokeStyle = ref.color
        ctx.fillStyle = ref.color
        ctx.setLineDash([5, 4])
        ctx.lineWidth = 1.5
        ctx.beginPath()
        if (ref.axis === "x") {
          ctx.moveTo(at, area.top)
          ctx.lineTo(at, area.bottom)
        } else {
          ctx.moveTo(area.left, at)
          ctx.lineTo(area.right, at)
        }
        ctx.stroke()
        ctx.setLineDash([])
        ctx.font = "12px system-ui, sans-serif"
        // A label stays inside the plot: on the left of a vertical line near the right edge.
        const width = ctx.measureText(ref.label).width
        const flip = ref.axis === "x" && at + 4 + width > area.right
        ctx.textAlign = ref.axis === "x" && !flip ? "left" : "right"
        if (ref.axis === "x") ctx.fillText(ref.label, flip ? at - 4 : at + 4, area.top + 12)
        // Above a horizontal line, or below it when the line is at the top of the plot.
        else ctx.fillText(ref.label, area.right - 4, at - 16 < area.top ? at + 14 : at - 4)
        ctx.restore()
      }
    },
  }

  // An axis always reaches its reference lines, so a threshold the data does not reach is still drawn.
  function referenceRange(spec, axis) {
    const values = (spec.references ?? []).filter((r) => r.axis === axis).map((r) => r.value)
    return values.length === 0 ? {} : { suggestedMin: Math.min(...values), suggestedMax: Math.max(...values) }
  }

  function axisOptions(data, which, colors) {
    const spec = data.spec
    const axis = spec.axes?.[which] ?? {}
    const firstY = spec.y.find((y) => (y.axis ?? "y") === which)
    const unit = firstY ? shownUnit(data, firstY.column) : undefined
    const title = axis.label ?? (firstY ? `${labelOf(data, firstY.column, firstY.label)}${unit ? ` (${unit})` : ""}` : "")
    return {
      type: axis.scale === "log" ? "logarithmic" : "linear",
      position: which === "y2" ? "right" : "left",
      beginAtZero: spec.type === "bar" ? true : axis.zero === true,
      ...referenceRange(spec, which),
      title: { display: Boolean(title), text: title, color: colors.ink },
      ticks: { color: colors.ink, callback: (value) => (firstY ? formatted(data, firstY.column, value) : value) },
      grid: { color: which === "y2" ? "transparent" : colors.grid },
    }
  }

  function build(data, colors) {
    const spec = data.spec
    const xName = spec.x.column
    const xLinear = spec.x.scale === "linear" || spec.x.scale === "log"
    const parts = groups(data)
    const datasets = []
    let colorIndex = 0
    const nextColor = () => colors.series[colorIndex++ % colors.series.length]
    const labels = xLinear ? undefined : [...new Set(data.rows.map((r) => r[xName]))]

    if (spec.type === "dumbbell") {
      // One row per unit: the two recorded values, joined by a thin bar.
      const [a, b] = spec.y
      const ca = nextColor()
      const cb = nextColor()
      datasets.push({
        type: "bar",
        label: `${labelOf(data, a.column, a.label)} to ${labelOf(data, b.column, b.label)}`,
        data: labels.map((l) => {
          const row = data.rows.find((r) => r[xName] === l)
          return [num(row?.[a.column]), num(row?.[b.column])]
        }),
        backgroundColor: rgb(colors.ink, 0.45),
        barThickness: 3,
        pfRaw: null,
        pfHidden: true,
      })
      for (const [y, color] of [
        [a, ca],
        [b, cb],
      ]) {
        datasets.push({
          type: "line",
          showLine: false,
          label: labelOf(data, y.column, y.label),
          data: labels.map((l) => num(data.rows.find((r) => r[xName] === l)?.[y.column])),
          pfRaw: labels.map((l) => data.rows.find((r) => r[xName] === l)?.[y.column]),
          pfColumn: y.column,
          borderColor: rgb(color),
          backgroundColor: rgb(color),
          pointRadius: 6,
          pointHoverRadius: 8,
        })
      }
      return { type: "bar", data: { labels, datasets } }
    }

    const sizeMax = spec.size ? Math.max(...data.rows.map((r) => num(r[spec.size]) ?? 0), 0) : 0
    for (const y of spec.y) {
      for (const part of parts) {
        const color = nextColor()
        // A series that is a number says of what ("speed 1.5"); a name stands alone. With several measures, the measure comes first.
        const seriesName = part.name === undefined ? undefined : Number.isFinite(Number(part.name)) ? `${labelOf(data, spec.series)} ${part.name}` : part.name
        const name = spec.y.length === 1 && seriesName ? seriesName : [labelOf(data, y.column, y.label), seriesName].filter(Boolean).join(" · ")
        const yAxisID = y.axis === "y2" ? "y2" : "y"
        const point = (row) => {
          const value = num(row[y.column])
          if (!xLinear) return value
          const p = { x: num(row[xName]), y: value }
          // A bubble's area follows the recorded size, so its radius goes with the square root.
          if (spec.type === "bubble") p.r = sizeMax > 0 ? 3 + 17 * Math.sqrt(Math.max(num(row[spec.size]) ?? 0, 0) / sizeMax) : 6
          return p
        }
        // On a numeric x axis a line joins the recorded cells of its column and passes over rows where the cell is empty (they belong to other
        // settings); on a category axis an empty cell stays a gap at its label.
        const rows = xLinear ? part.rows.filter((r) => num(r[y.column]) !== null).sort((r1, r2) => num(r1[xName]) - num(r2[xName])) : labels.map((l) => part.rows.find((r) => r[xName] === l) ?? {})
        const ds = {
          type: spec.type === "bubble" ? "bubble" : spec.type === "scatter" ? "scatter" : spec.type === "bar" ? "bar" : "line",
          label: name,
          data: rows.map(point),
          pfRaw: rows.map((r) => r[y.column]),
          pfColumn: y.column,
          pfX: rows.map((r) => r[xName]),
          pfSeries: part.name,
          yAxisID,
          borderColor: rgb(color),
          backgroundColor: rgb(color, spec.type === "bar" ? 0.75 : spec.type === "bubble" ? 0.45 : 1),
          borderWidth: spec.type === "bar" ? 0 : 2,
          pointRadius: spec.type === "line" ? 3 : 5,
          spanGaps: false,
          tension: 0,
        }
        if (y.low && y.high) {
          ds.pfInterval = rows.map((r) => [num(r[y.low]), num(r[y.high])])
          if (spec.type === "line") {
            // A line's interval is a band between the recorded bounds.
            const bound = (col) => rows.map((r) => (xLinear ? { x: num(r[xName]), y: num(r[col]) } : num(r[col])))
            const band = rgb(color, 0.18)
            datasets.push({ type: "line", label: `${name} low`, data: bound(y.low), yAxisID, borderWidth: 0, pointRadius: 0, fill: false, pfBand: true, pfHidden: true })
            datasets.push({ type: "line", label: `${name} high`, data: bound(y.high), yAxisID, borderWidth: 0, pointRadius: 0, backgroundColor: band, fill: "-1", pfBand: true, pfHidden: true })
          }
        }
        datasets.push(ds)
      }
    }
    const type = spec.type === "bubble" ? "bubble" : spec.type === "scatter" ? "scatter" : spec.type === "bar" ? "bar" : "line"
    return { type, data: { labels, datasets } }
  }

  function config(data, colors) {
    const spec = data.spec
    const { type, data: chartData } = build(data, colors)
    const xLinear = spec.x.scale === "linear" || spec.x.scale === "log"
    const xUnit = shownUnit(data, spec.x.column)
    const xTitle = spec.x.label ?? `${labelOf(data, spec.x.column)}${xUnit ? ` (${xUnit})` : ""}`
    const scales = {
      x: {
        type: spec.x.scale === "log" ? "logarithmic" : xLinear ? "linear" : "category",
        ...(xLinear ? referenceRange(spec, "x") : {}),
        title: { display: true, text: xTitle, color: colors.ink },
        ticks: xLinear ? { color: colors.ink, callback: (value) => formatted(data, spec.x.column, value) } : { color: colors.ink },
        grid: { color: colors.grid },
      },
      y: axisOptions(data, "y", colors),
    }
    if (spec.y.some((y) => y.axis === "y2")) scales.y2 = axisOptions(data, "y2", colors)
    return {
      type,
      data: chartData,
      plugins: [intervals, references],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: reduceMotion() ? false : { duration: 500 },
        interaction: { mode: spec.type === "line" ? "index" : "nearest", intersect: spec.type !== "line" },
        scales,
        plugins: {
          legend: {
            display: chartData.datasets.filter((d) => !d.pfHidden).length > 1,
            labels: { color: colors.ink, filter: (item, d) => !d.datasets[item.datasetIndex].pfHidden },
          },
          tooltip: {
            filter: (item) => !item.dataset.pfHidden,
            callbacks: {
              // On a numeric x axis the title names the recorded x of the point, which the label alone would not show.
              title(items) {
                const item = items[0]
                if (!item) return ""
                const x = item.dataset.pfX?.[item.dataIndex]
                return xLinear && x !== undefined ? `${xTitle}: ${formatted(data, spec.x.column, x)}` : item.label
              },
              // The label shows the recorded cell in the format of its column, and its interval when there is one.
              label(item) {
                const ds = item.dataset
                if (ds.type === "bar" && Array.isArray(item.raw)) return ds.label
                const raw = ds.pfRaw?.[item.dataIndex] ?? item.formattedValue
                const iv = ds.pfInterval?.[item.dataIndex]
                const show = (v) => formatted(data, ds.pfColumn, v)
                return `${ds.label}: ${show(raw)}${iv && iv[0] !== null ? ` [${show(iv[0])}, ${show(iv[1])}]` : ""}`
              },
            },
          },
          pfReferences: { lines: (spec.references ?? []).map((r) => ({ ...r, color: colors.reference })) },
        },
      },
    }
  }

  function draw(el) {
    let data
    try {
      data = JSON.parse(el.dataset.chart)
    } catch {
      return
    }
    const canvas = el.querySelector("canvas")
    if (!canvas || typeof Chart === "undefined") return
    charts.get(el)?.destroy()
    const cfg = config(data, theme(el))
    cfg.options.onHover = (_event, active, chart) => lightRows(el, chart, active)
    charts.set(el, new Chart(canvas, cfg))
    linkRows(el)
  }

  // In a figure card the values a chart draws sit beside it. A row and a mark are the same recorded cell: hovering one lights the other.
  // A row is matched by its recorded x and series value, read as text, so nothing is recomputed.
  const rowsOf = (el) => [...(el.closest(".pf-figcard")?.querySelectorAll(".pf-figtable tbody tr[data-x]") ?? [])]
  const xAt = (chart, ds, j) => ds.pfX?.[j] ?? chart.data.labels?.[j]
  const matches = (chart, ds, j, row) => String(xAt(chart, ds, j)) === row.dataset.x && (row.dataset.series === undefined || ds.pfSeries === undefined || String(ds.pfSeries) === row.dataset.series)

  function lightRows(el, chart, active) {
    const rows = rowsOf(el)
    for (const row of rows) {
      const lit = active.some((a) => {
        const ds = chart.data.datasets[a.datasetIndex]
        return ds && !ds.pfHidden && matches(chart, ds, a.index, row)
      })
      row.classList.toggle("pf-lit", lit)
    }
  }

  function linkRows(el) {
    const rows = rowsOf(el)
    if (rows.length === 0 || el.dataset.pfLinked) return
    el.dataset.pfLinked = "1"
    el.querySelector("canvas")?.addEventListener("mouseleave", () => rows.forEach((r) => r.classList.remove("pf-lit")))
    for (const row of rows) {
      row.addEventListener("mouseenter", () => {
        const chart = charts.get(el)
        if (!chart) return
        const active = []
        chart.data.datasets.forEach((ds, i) => {
          if (ds.pfHidden || !chart.isDatasetVisible(i)) return
          ds.data.forEach((_, j) => {
            if (matches(chart, ds, j, row)) active.push({ datasetIndex: i, index: j })
          })
        })
        chart.setActiveElements(active)
        const first = active[0] && chart.getDatasetMeta(active[0].datasetIndex).data[active[0].index]
        chart.tooltip?.setActiveElements(active, first ? { x: first.x, y: first.y } : { x: 0, y: 0 })
        chart.update()
      })
      row.addEventListener("mouseleave", () => {
        const chart = charts.get(el)
        if (!chart) return
        chart.setActiveElements([])
        chart.tooltip?.setActiveElements([], { x: 0, y: 0 })
        chart.update()
      })
    }
  }

  function drawAll() {
    for (const el of document.querySelectorAll(".pf-chartjs[data-chart]")) draw(el)
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", drawAll)
  else drawAll()
  // Starlight switches the theme by changing `data-theme`; the charts take the new colours.
  new MutationObserver(drawAll).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] })
})()
