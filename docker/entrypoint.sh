#!/bin/sh
# Modes:
#   serve   (default) serve the site on PORT and follow the mounted study: a change in it shows up in the open page
#   build   write a static snapshot of the mounted study into OUT_DIR, then exit
#   typeset <paper> [options]   typeset the paper at <paper> (a folder in the mounted study, such as papers/main) with Typst into OUT_DIR, then exit;
#           the options are those of `node src/typeset/main.ts --help`. Typst reads extra fonts from TYPST_FONT_PATHS.
# Anything else is run as a command (for example `sh`).
# Set WATCH_POLL=1 when changes are not noticed (some network mounts and container volumes do not report them).
set -eu
cd /app
mode="${1:-serve}"
case "$mode" in
  serve)
    export NODE_ENV=development
    exec node_modules/.bin/astro dev --host 0.0.0.0 --port "${PORT:-8080}"
    ;;
  build)
    # Astro moves files from its work folder into the output folder with rename(), which fails across devices, so a mounted OUT_DIR is filled by a copy.
    target="${OUT_DIR:-/output}"
    export NODE_ENV=production OUT_DIR=/tmp/site
    rm -rf /tmp/site
    node_modules/.bin/astro build
    mkdir -p "$target"
    cp -R /tmp/site/. "$target"/
    ;;
  typeset)
    shift
    [ $# -gt 0 ] || { echo "entrypoint: typeset needs the paper folder, relative to the study (for example papers/main)" >&2; exit 2; }
    paper="$1"
    shift
    case "$paper" in /*) ;; *) paper="${STUDY_DIR:-/study}/$paper" ;; esac
    exec node src/typeset/main.ts "$paper" --out "${OUT_DIR:-/output}" "$@"
    ;;
  *)
    exec "$@"
    ;;
esac
