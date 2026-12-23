#!/bin/sh
# Smoke test of the built image against a real study, in its three modes.
#   scripts/smoke-image.sh <image> <study-dir>
# `build` must write the site into a mounted folder (a cross-device rename once broke exactly this), `typeset` must turn the first paper of the study into a PDF,
# and `serve` must answer with the pages of the study.
set -eu

image="${1:?usage: smoke-image.sh <image> <study-dir>}"
study="$(cd "${2:?usage: smoke-image.sh <image> <study-dir>}" && pwd)"
port="${SMOKE_PORT:-18080}"
out="$(mktemp -d)"
name="pfv-smoke-$$"
# The container runs as an unprivileged user, whatever user owns the folder here, so the files it writes into `$out` may not be removable from here.
# Cleanup removes them through the image first and never fails: a failing EXIT trap would turn a passed smoke test into exit code 1.
cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker run --rm -v "$out:/output" "$image" sh -c 'rm -rf /output/* /output/.[!.]*' >/dev/null 2>&1 || true
  rm -rf "$out" 2>/dev/null || true
}
trap cleanup EXIT
chmod 777 "$out"

echo "== build mode"
docker run --rm -v "$study:/study:ro" -v "$out:/output" "$image" build
for page in index.html report/index.html verdicts/index.html hypotheses/index.html data/index.html products/index.html; do
  test -s "$out/$page" || { echo "missing in the built site: $page" >&2; exit 1; }
done
ls "$out"/hypotheses/h-*/index.html >/dev/null || { echo "no hypothesis page was built" >&2; exit 1; }
# The study's papers are read with `paperflow paper ...`: a CLI without those commands builds no paper page and reports the paper as unreadable.
ls "$out"/papers/*/index.html >/dev/null || { echo "no paper page was built" >&2; exit 1; }
if grep -q "A paper cannot be read" "$out/papers/index.html"; then echo "a paper of the study cannot be read" >&2; exit 1; fi
ls "$out"/papers/*/paper.pdf >/dev/null || { echo "no paper PDF was built" >&2; exit 1; }

if ls "$study"/posters/*/POSTER.yaml >/dev/null 2>&1; then
  ls "$out"/posters/*/sheet/index.html >/dev/null || { echo "no poster sheet was built" >&2; exit 1; }
  if grep -q "A poster cannot be read" "$out/posters/index.html"; then echo "a poster of the study cannot be read" >&2; exit 1; fi
fi

echo "== typeset mode"
paper="$(cd "$study" && ls -d papers/*/PAPER.yaml 2>/dev/null | head -n 1 | xargs -r dirname)"
if [ -n "$paper" ]; then
  docker run --rm -v "$out:/output" "$image" sh -c 'rm -rf /output/*'
  docker run --rm -v "$study:/study:ro" -v "$out:/output" "$image" typeset "$paper"
  for file in paper.typ paper.pdf notes.md; do
    test -s "$out/$file" || { echo "typeset wrote no $file for $paper" >&2; exit 1; }
  done
else
  echo "the study has no paper; skipped"
fi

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
