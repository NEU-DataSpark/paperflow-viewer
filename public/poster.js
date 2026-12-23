// The sheet of a poster: enlarges the type until the panels are full, scales the sheet to the window on screen, and marks every panel whose content does
// not fit. That mark stays in print, so nothing is cut without saying so. Type is never made smaller than the sheet was drawn with.
// Loaded after Chart.js and before charts.js.
;(() => {
  const sheet = document.querySelector(".pf-sheet")
  if (!sheet) return
  if (typeof Chart !== "undefined") {
    // Charts are drawn once, sharp enough to print.
    Chart.defaults.devicePixelRatio = 4
    Chart.defaults.animation = false
    // Chart.js sizes a chart by the box it sees on screen, which the scaled sheet distorts: the charts are then too large and cut off, more so
    // in a wider window. They are sized from the layout instead (see resizeCharts).
    Chart.register({ id: "pfSheetSize", beforeInit: (chart) => void (chart.options.responsive = false) })
  }

  function resizeCharts() {
    if (typeof Chart === "undefined") return
    for (const chart of Object.values(Chart.instances)) chart.resize(chart.canvas.parentElement.clientWidth, chart.canvas.parentElement.clientHeight)
  }

  // How far the type may grow over the size the sheet was drawn with.
  const GROW = 1.4
  const base = parseFloat(sheet.style.getPropertyValue("--base"))
  const panels = [...sheet.querySelectorAll(".pf-panel")]
  const bodyOf = (panel) => panel.querySelector(".pf-panel-body")

  function size(factor) {
    sheet.style.setProperty("--base", `${(base * factor).toFixed(2)}px`)
    // Chart labels are 12px before enlarging; this keeps them a little under the body text.
    sheet.style.setProperty("--chart", ((base * factor) / 14).toFixed(3))
  }
  const full = () => panels.some((panel) => bodyOf(panel).scrollHeight - bodyOf(panel).clientHeight > 1 || bodyOf(panel).scrollWidth - bodyOf(panel).clientWidth > 1)

  // One type size for the whole sheet: the largest at which the fullest panel still fits.
  function grow() {
    size(1)
    if (full()) return
    let low = 1
    let high = GROW
    for (let i = 0; i < 8; i++) {
      const middle = (low + high) / 2
      size(middle)
      if (full()) high = middle
      else low = middle
    }
    size(low)
  }

  function room() {
    for (const panel of panels) {
      const body = bodyOf(panel)
      const style = getComputedStyle(body)
      const blocks = [...body.children]
      const used = blocks.reduce((sum, b) => sum + b.offsetHeight, 0) + Math.max(0, blocks.length - 1) * parseFloat(style.rowGap) + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)
      const left = Math.round((1 - used / body.clientHeight) * 100)
      panel.classList.toggle("pf-room", left >= 15)
      if (left >= 15) panel.dataset.room = `Room left: ${left}%`
      else delete panel.dataset.room
    }
  }

  function layout() {
    grow()
    resizeCharts()
    mark()
    room()
    fit()
  }

  function fit() {
    const scale = Math.min(1, document.documentElement.clientWidth / sheet.offsetWidth)
    sheet.style.setProperty("--scale", scale)
    document.body.style.height = `${sheet.offsetHeight * scale}px`
  }

  function mark() {
    for (const panel of sheet.querySelectorAll(".pf-panel")) {
      const body = panel.querySelector(".pf-panel-body")
      // A table that is wider than its panel is cut just as silently as a panel that is too full.
      const found = [
        [body.scrollHeight - body.clientHeight, body.clientHeight, "too tall"],
        [body.scrollWidth - body.clientWidth, body.clientWidth, "too wide"],
      ]
        .filter(([over]) => over > 1)
        .map(([over, size, how]) => `${Math.ceil((over / size) * 100)}% ${how}`)
      panel.classList.toggle("pf-over", found.length > 0)
      if (found.length > 0) panel.dataset.over = `Does not fit: ${found.join(", ")}`
      else delete panel.dataset.over
    }
  }

  window.addEventListener("resize", fit)
  // Images and fonts change what fits.
  window.addEventListener("load", () => document.fonts.ready.then(layout))
  window.addEventListener("beforeprint", mark)
  size(1)
  fit()
})()
