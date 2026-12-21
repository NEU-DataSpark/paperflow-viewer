#!/bin/sh
# Modes:
#   serve   (default) render the mounted study, build the site into OUT_DIR and serve it on PORT
#   build   render the mounted study and write the static site into OUT_DIR, then exit
#   render  only write the presentation page into RENDER_DIR
# Anything else is run as a command (for example `sh`).
set -eu
cd /app
mode="${1:-serve}"
case "$mode" in
  serve)
    node scripts/render.mjs
    node_modules/.bin/astro build
    exec node_modules/.bin/astro preview --host 0.0.0.0 --port "${PORT:-8080}"
    ;;
  build)
    node scripts/render.mjs
    node_modules/.bin/astro build
    ;;
  render)
    node scripts/render.mjs
    ;;
  *)
    exec "$@"
    ;;
esac
