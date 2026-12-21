/** Splits a text file (the report, or the text of a paper) into the bodies of its `## id` headings, keyed by the lower-case id. */
export function splitText(markdown: string): Map<string, string> {
  const parts = new Map<string, string>()
  let id: string | undefined
  let lines: string[] = []
  const flush = () => {
    if (id !== undefined) parts.set(id, lines.join("\n").trim())
  }
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^##\s+(\S+)\s*$/.exec(line)
    if (heading) {
      flush()
      id = heading[1]!.toLowerCase()
      lines = []
    } else lines.push(line)
  }
  flush()
  return parts
}
