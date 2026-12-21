# Paperflow Viewer: agent guide

For people, see `README.md`. This repository is a child repository of the NEU-DataSpark monorepo (`repos/paperflow-viewer`): commit inside it, never in the root repository. Commit on `main` and `git push origin main`; the NAS relays `main` to GitHub through `.gitea/workflows/sync-main.yml`. Never push to the `github` remote yourself.

Everything in this repository is in English: docs, code, comments and commit messages.

## What it is

A Docker image that attaches to a Paperflow study (mounted at `/study`) and serves or builds its result page. `scripts/render.mjs` runs `paperflow render`; `src/pages/index.html.ts` passes the rendered `index.html` through Astro unchanged. The viewer must not change what the study says: any change to the page content belongs in `NEU-DataSpark/paperflow` (`src/render.ts`).

## Layout

| Path | Purpose |
| --- | --- |
| `scripts/render.mjs` | Runs the Paperflow CLI; exits 2 when no `STUDY.yaml`, 3 when the CLI cannot run, otherwise the CLI's exit code |
| `src/pages/index.html.ts` | Astro endpoint that returns the rendered page |
| `Dockerfile`, `docker/entrypoint.sh` | Image: builds the CLI from `PAPERFLOW_REPO` at `PAPERFLOW_REF`, modes `serve`, `build`, `render` |
| `scripts/check-registry-neutrality.mjs` | Copy of the guard used in the other Paperflow repositories |
| `.gitea/workflows/sync-main.yml` | NAS to GitHub, `main` only. Needs the secret `GH_SYNC_TOKEN` |

## Commands

```bash
pnpm install
pnpm run check            # Vite Plus: no semicolons, printWidth 200
pnpm run typecheck
pnpm test
pnpm run check:registry   # lockfile and tracked files must not name a private mirror
```
