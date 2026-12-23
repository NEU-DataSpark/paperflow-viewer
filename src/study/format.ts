// Display helpers. They change how a recorded value is shown, never the value.

/** Rounds in decimal, half away from zero, so that 31.45 shows as 31.5 although its binary value is a little below. */
function roundHalfAwayFromZero(value: number, decimals: number): string {
  const rounded = Math.round(Number(`${Math.abs(value)}e${decimals}`))
  return `${value < 0 && rounded !== 0 ? "-" : ""}${Number(`${rounded}e-${decimals}`).toFixed(decimals)}`
}

/**
 * Shows a recorded value the way its column declares: `format` is `0`, `0.00` or `#,##0.0` (fixed decimals, optional thousands separator), with a trailing `%` for a percentage.
 * `unit` follows the value unless the format already shows it. Anything else, and any value that is not a plain number, is shown as recorded.
 * `{ unit: false }` leaves the unit out: prose writes it after the marker itself (`{{cell:P-001#2.0@total_s}} s`), so a value in a sentence is shown without it.
 */
export function formatValue(value: string, column?: { unit?: string; format?: string }, options: { unit?: boolean } = {}): string {
  if (options.unit === false && column?.unit) return formatValue(value, { format: column.format })
  const format = /^(#,##)?0(?:\.(0+))?(%)?$/.exec(column?.format ?? "")
  const number = Number(value)
  if (!format || value.trim() === "" || !Number.isFinite(number)) return column?.unit && !column.format?.includes("%") ? `${value} ${column.unit}` : value
  const decimals = format[2]?.length ?? 0
  const scaled = format[3] ? Number((number * 100).toPrecision(12)) : number
  const [whole = "", fraction] = roundHalfAwayFromZero(scaled, decimals).split(".")
  const text = `${format[1] ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : whole}${fraction !== undefined ? `.${fraction}` : ""}`
  return format[3] ? `${text}%` : column?.unit ? `${text} ${column.unit}` : text
}

/** Parses CSV (RFC 4180: quoted fields, doubled quotes, newlines inside quotes) into a header and rows keyed by column name. */
export function parseCsv(text: string): { header: string[]; rows: Record<string, string>[] } {
  const records: string[][] = []
  let row: string[] = []
  let field = ""
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"'
        i++
      } else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ",") {
      row.push(field)
      field = ""
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++
      row.push(field)
      records.push(row)
      row = []
      field = ""
    } else field += c
  }
  if (field !== "" || row.length > 0) {
    row.push(field)
    records.push(row)
  }
  const [header = [], ...body] = records.filter((r) => !(r.length === 1 && r[0] === ""))
  return { header, rows: body.map((r) => Object.fromEntries(header.map((name, i) => [name, r[i] ?? ""]))) }
}

/** Escapes text for use inside Markdown or inline HTML, so study text can never become markup. */
export const esc = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/** Text for a Markdown table cell: escaped, with no line breaks and no pipe. */
export const cell = (text: string | undefined): string =>
  esc(text ?? "")
    .replace(/\|/g, "&#124;")
    .replace(/\r?\n/g, " ")
