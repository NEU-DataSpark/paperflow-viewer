import { execFile } from "node:child_process"
import { isAbsolute, resolve } from "node:path"

// Runs the Paperflow CLI and reads what it prints with `--json`. Shared by the study and the papers.

export interface CliOptions {
  /** Folder the command runs on and in: the root of a study (has STUDY.yaml) or of a paper (has PAPER.yaml). */
  studyDir: string
  /** The Paperflow CLI. A `.mjs` or `.js` file is run with Node. */
  bin: string
}

export interface CliResult {
  code: number
  stdout: string
  stderr: string
  /** Set when the command could not be started. */
  spawnError?: string
}

function runCli(options: CliOptions, args: string[]): Promise<CliResult> {
  // A relative path to the CLI is read from where the viewer was started, not from the folder the command runs in (which may be a study or a paper, at any depth).
  const bin = !isAbsolute(options.bin) && /[\\/]/.test(options.bin) ? resolve(options.bin) : options.bin
  const script = /\.(mjs|cjs|js)$/.test(bin)
  const file = script ? process.execPath : bin
  const argv = script ? [bin, ...args] : args
  return new Promise((done) => {
    execFile(file, argv, { cwd: options.studyDir, maxBuffer: 64 * 1024 * 1024, encoding: "utf8" }, (error, stdout, stderr) => {
      if (error && typeof error.code === "string") return done({ code: 3, stdout: "", stderr, spawnError: `${error.code}: ${error.message}` })
      done({ code: typeof error?.code === "number" ? error.code : 0, stdout, stderr })
    })
  })
}

/** Runs a command that prints JSON. A non-zero exit still carries JSON when the study has errors, so the exit code is reported, not thrown. */
export async function json<T>(options: CliOptions, args: string[]): Promise<{ value?: T; result: CliResult }> {
  const result = await runCli(options, [...args, options.studyDir, "--json"].filter(Boolean))
  try {
    return { value: JSON.parse(result.stdout) as T, result }
  } catch {
    return { result }
  }
}

export function failure(result: CliResult, what: string): string {
  if (result.spawnError) return `Could not run the Paperflow CLI (${result.spawnError}). Install it or set PAPERFLOW_BIN.`
  const detail = (result.stderr || result.stdout).trim().split("\n").slice(0, 6).join("\n")
  return `\`paperflow ${what}\` failed (exit ${result.code})${detail ? `:\n${detail}` : "."}`
}

/** Runs `task` over `items` with at most `limit` running at once, keeping the order of the results. */
export async function pool<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = []
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++
        results[index] = await task(items[index]!)
      }
    }),
  )
  return results
}
