#!/bin/sh
# Smoke test of the built image against a real study, in both modes.
#   scripts/smoke-image.sh <image> <study-dir>
# `build` must write the site into a mounted folder (a cross-device rename once broke exactly this), and `serve` must answer with the pages of the study.
set -eu

image="${1:?usage: smoke-image.sh <image> <study-dir>}"
study="$(cd "${2:?usage: smoke-image.sh <image> <study-dir>}" && pwd)"
port="${SMOKE_PORT:-18080}"
out="$(mktemp -d)"
name="pfv-smoke-$$"
trap 'docker rm -f "$name" >/dev/null 2>&1 || true; rm -rf "$out"' EXIT
# The container runs as an unprivileged user, whatever user owns the folder here.
chmod 777 "$out"

echo "== build mode"
docker run --rm -v "$study:/study:ro" -v "$out:/output" "$image" build
for page in index.html report/index.html verdicts/index.html hypotheses/index.html data/index.html products/index.html; do
  test -s "$out/$page" || { echo "missing in the built site: $page" >&2; exit 1; }
done
ls "$out"/hypotheses/h-*/index.html >/dev/null || { echo "no hypothesis page was built" >&2; exit 1; }

echo "== serve mode"
docker run -d --name "$name" -p "$port:8080" -v "$study:/study:ro" "$image" >/dev/null
up=""
for _ in $(seq 1 60); do
  if curl -fsS "http://localhost:$port/" >/dev/null 2>&1; then up=1; break; fi
  sleep 1
done
[ -n "$up" ] || { echo "the site did not answer within 60 s" >&2; docker logs "$name" >&2; exit 1; }
page="$(curl -fsS "http://localhost:$port/hypotheses/h-001/")"
echo "$page" | grep -q "H-001" || { echo "the page of H-001 does not show the study" >&2; docker logs "$name" >&2; exit 1; }
page="$(curl -fsS "http://localhost:$port/report/")"
echo "$page" | grep -q 'class="pf-cell"' || { echo "the report shows no number read from a product" >&2; exit 1; }
echo "smoke test passed"
