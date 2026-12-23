#!/bin/sh
# Build the viewer image from the local checkouts and install it on this machine, so the latest local changes can be tried before they are pushed.
#   scripts/install-local.sh [--paperflow <dir>] [--tag <image>] [--runtime docker|podman]
# The viewer comes from this working tree and the Paperflow CLI from a local Paperflow checkout (default: ../paperflow), both with uncommitted changes included.
# Files that git ignores in the Paperflow checkout (node_modules, dist) are left out: the CLI is built inside the image, as in the published one.
# Then use it with `PAPERFLOW_VIEWER_IMAGE=paperflow-viewer:local paperflow viewer <study> --no-update`, or with `docker run` as in README.md.
set -eu

usage() {
  sed -n '2,6p' "$0" | sed 's/^# \{0,1\}//'
  exit "${1:-0}"
}

here="$(cd "$(dirname "$0")/.." && pwd)"
paperflow="${PAPERFLOW_SRC:-$here/../paperflow}"
tag="${PAPERFLOW_VIEWER_LOCAL_TAG:-paperflow-viewer:local}"
runtime="${PAPERFLOW_CONTAINER_RUNTIME:-}"

while [ $# -gt 0 ]; do
  case "$1" in
    --paperflow) paperflow="${2:?--paperflow needs a folder}"; shift 2 ;;
    --tag) tag="${2:?--tag needs an image name}"; shift 2 ;;
    --runtime) runtime="${2:?--runtime needs docker or podman}"; shift 2 ;;
    -h | --help) usage 0 ;;
    *) echo "install-local.sh: unknown argument: $1" >&2; usage 2 ;;
  esac
done

# Same choice as `paperflow viewer`: the first of Docker and Podman that works, so the image lands in the store that command reads.
if [ -z "$runtime" ]; then
  for candidate in docker podman; do
    if "$candidate" info >/dev/null 2>&1; then runtime="$candidate"; break; fi
  done
  [ -n "$runtime" ] || { echo "install-local.sh: neither docker nor podman is usable; pass --runtime" >&2; exit 3; }
fi
case "$runtime" in
  docker | podman) ;;
  *) echo "install-local.sh: unknown runtime \"$runtime\": use docker or podman" >&2; exit 2 ;;
esac

# A root process that shares the user's ~/.docker/buildx (for example a deployment tool that mounts it into a root build container) leaves root-owned
# files there, and `docker build` as the user fails with "open .../buildx/activity/default: permission denied". Use a buildx folder of our own then.
if [ "$runtime" = docker ] && [ -z "${BUILDX_CONFIG:-}" ]; then
  buildx_dir="${DOCKER_CONFIG:-$HOME/.docker}/buildx"
  for f in "$buildx_dir"/activity/*; do
    if [ -e "$f" ] && [ ! -w "$f" ]; then
      BUILDX_CONFIG="${XDG_STATE_HOME:-$HOME/.local/state}/paperflow-viewer/buildx"
      export BUILDX_CONFIG
      mkdir -p "$BUILDX_CONFIG"
      echo "install-local.sh: $f is not writable (owned by another user); using BUILDX_CONFIG=$BUILDX_CONFIG" >&2
      break
    fi
  done
fi

[ -f "$paperflow/package.json" ] || { echo "install-local.sh: no Paperflow checkout at $paperflow; pass --paperflow <dir>" >&2; exit 2; }
paperflow="$(cd "$paperflow" && pwd)"
git -C "$paperflow" rev-parse --is-inside-work-tree >/dev/null 2>&1 || { echo "install-local.sh: $paperflow is not a git checkout" >&2; exit 2; }

describe() {
  rev="$(git -C "$1" rev-parse --short HEAD 2>/dev/null || echo unknown)"
  if [ -n "$(git -C "$1" status --porcelain 2>/dev/null)" ]; then echo "$rev-dirty"; else echo "$rev"; fi
}
viewer_rev="$(describe "$here")"
paperflow_rev="$(describe "$paperflow")"

stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/paperflow"
# Tracked files and new files that are not ignored, as they are now in the working tree; a tracked file deleted locally is skipped.
git -C "$paperflow" ls-files -z --cached --others --exclude-standard \
  | (cd "$paperflow" && xargs -0 sh -c 'for f; do [ -e "$f" ] && printf "%s\n" "$f"; done' sh) \
  | tar -C "$paperflow" -cf - -T - \
  | tar -C "$stage/paperflow" -xf -

echo "== building $tag with $runtime (viewer $viewer_rev, paperflow $paperflow_rev from $paperflow)"
"$runtime" build \
  --build-context "paperflow-src=$stage" \
  --label "org.opencontainers.image.revision=$viewer_rev" \
  --label "io.github.paperflow-org.paperflow.revision=$paperflow_rev" \
  -t "$tag" \
  "$here"

cli_version="$("$runtime" run --rm --entrypoint paperflow "$tag" --version 2>/dev/null || echo unknown)"
echo "== installed $tag ($runtime): viewer $viewer_rev, paperflow $paperflow_rev, CLI $cli_version"
echo "Run it:"
echo "  PAPERFLOW_VIEWER_IMAGE=$tag paperflow viewer <study-dir> --no-update"
echo "  $runtime run --rm -p 8080:8080 -v <study-dir>:/study:ro $tag"
