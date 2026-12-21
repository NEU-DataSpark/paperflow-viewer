# Paperflow Viewer

Paperflow Viewer is a Docker container that attaches to a [Paperflow](https://github.com/NEU-DataSpark/paperflow) study and turns it into a static site, so the result page can be read in a browser without setting anything up. It is built with [Astro](https://astro.build).

The page itself is written by `paperflow render`: overview, recorded verdicts, report with its numbers read from the products, sources, products and warnings. The viewer arranges nothing and judges nothing; it builds and serves the page. A study with errors is refused and no page is produced.

## Use

The image is published to GitHub Container Registry as `ghcr.io/neu-dataspark/paperflow-viewer` (`edge` follows `main`, version tags `vX.Y.Z` give `X.Y.Z`, `X.Y` and `latest`).

```bash
# Build the page from a study and serve it on http://localhost:8080
docker run --rm -p 8080:8080 -v /path/to/study:/study:ro ghcr.io/neu-dataspark/paperflow-viewer:edge
```

To build the image yourself:

```bash
docker build -t paperflow-viewer .

# Build the page from a study and serve it on http://localhost:8080
docker run --rm -p 8080:8080 -v /path/to/study:/study:ro paperflow-viewer

# Only write the static files (for GitHub Pages or any web server), then exit
docker run --rm -v /path/to/study:/study:ro -v "$PWD/site:/output" paperflow-viewer build
```

The folder mounted at `/study` is the root of the study (it has `STUDY.yaml`). Modes: `serve` (default), `build`, `render`; any other command is run as given.

The Paperflow CLI is not on npm yet, so the image builds it from its repository. Pin it for a reproducible image: `docker build --build-arg PAPERFLOW_REF=<tag-or-commit> -t paperflow-viewer .`.

| Variable | Default | Meaning |
| --- | --- | --- |
| `STUDY_DIR` | `/study` | Root of the study |
| `OUT_DIR` | `/output` | Where `build` writes the site |
| `PORT` | `8080` | Port of `serve` |
| `SITE_BASE` | `/` | Base path, for serving below a path |

## Develop

Needs Node 22 or later, pnpm and a built Paperflow CLI.

```bash
pnpm install
STUDY_DIR=../paperflow-demo PAPERFLOW_BIN=../paperflow/dist/cli.mjs pnpm run build   # site in dist/
pnpm run check && pnpm run typecheck && pnpm test
```

## License

Apache License 2.0. See `LICENSE` and `NOTICE`.
