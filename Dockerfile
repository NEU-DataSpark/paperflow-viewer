# syntax=docker/dockerfile:1
#
# Paperflow Viewer: attach it to a Paperflow study and read it in a browser.
#   docker build -t paperflow-viewer .
#   docker run --rm -p 8080:8080 -v /path/to/study:/study:ro paperflow-viewer          # serve the site and follow changes in the study
#   docker run --rm -v /path/to/study:/study:ro -v "$PWD/site:/output" paperflow-viewer build   # write a static snapshot to ./site and exit
#   docker run --rm -v /path/to/study:/study:ro -v "$PWD/out:/output" paperflow-viewer typeset papers/<paper>   # typeset a paper with Typst into ./out and exit
ARG NODE_VERSION=24

# --- The Paperflow source, taken from its repository rather than npm, so the image can follow an unreleased commit. Pin PAPERFLOW_REF to a tag or a commit for a reproducible image.
# scripts/install-local.sh replaces this stage with a local checkout: `--build-context paperflow-src=<dir>`, where <dir>/paperflow holds the source.
FROM node:${NODE_VERSION}-slim AS paperflow-src
ARG PAPERFLOW_REPO=https://github.com/paperflow-org/paperflow.git
ARG PAPERFLOW_REF=main
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /paperflow
RUN git init -q . && git remote add origin "${PAPERFLOW_REPO}" && git fetch -q --depth 1 origin "${PAPERFLOW_REF}" && git checkout -q FETCH_HEAD && rm -rf .git

# --- The Paperflow CLI, built from that source.
FROM node:${NODE_VERSION}-slim AS cli
ARG PNPM_VERSION=12.16.1
RUN npm install -g pnpm@${PNPM_VERSION}
COPY --from=paperflow-src /paperflow /opt/paperflow
WORKDIR /opt/paperflow
RUN pnpm install --frozen-lockfile && pnpm run build && CI=true pnpm prune --prod

# --- Typst, the typesetter of `typeset`: one static binary with its fonts built in. Change the checksums with the version (they are the digests of the release assets).
FROM node:${NODE_VERSION}-slim AS typst
ARG TYPST_VERSION=0.15.1
ARG TYPST_SHA256_AMD64=a6d077d0a95eed5a2eba715b2dae06be954f624ccbf85758a03f389ded33118c
ARG TYPST_SHA256_ARM64=5aa8d74a3d906e60ea12a66ac2f37f8eef1b14cbad7182a745e393a10c23dcee
ARG TARGETARCH
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl xz-utils && rm -rf /var/lib/apt/lists/*
RUN set -eu; \
  case "${TARGETARCH:-amd64}" in \
    amd64) arch=x86_64; sum="${TYPST_SHA256_AMD64}" ;; \
    arm64) arch=aarch64; sum="${TYPST_SHA256_ARM64}" ;; \
    *) echo "no Typst build for ${TARGETARCH}" >&2; exit 1 ;; \
  esac; \
  curl -fsSL -o /tmp/typst.tar.xz "https://github.com/typst/typst/releases/download/v${TYPST_VERSION}/typst-${arch}-unknown-linux-musl.tar.xz"; \
  echo "${sum}  /tmp/typst.tar.xz" | sha256sum -c -; \
  mkdir /tmp/typst && tar -xJf /tmp/typst.tar.xz -C /tmp/typst --strip-components=1; \
  install -m 0755 /tmp/typst/typst /usr/local/bin/typst

# --- The viewer: Astro and its production dependencies.
FROM node:${NODE_VERSION}-slim AS deps
ARG PNPM_VERSION=12.16.1
RUN npm install -g pnpm@${PNPM_VERSION}
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod

# --- The runtime image.
FROM node:${NODE_VERSION}-slim
ENV STUDY_DIR=/study \
  OUT_DIR=/output \
  PAPERFLOW_BIN=/usr/local/bin/paperflow \
  TYPST_BIN=/usr/local/bin/typst \
  PORT=8080
# The CLI asks Git about the study, its papers and posters; without `git` it reports them as not under Git (W-NO-GIT). The mount may belong to another user (rootless Podman), so /study is marked safe.
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/* && git config --system --add safe.directory "${STUDY_DIR}"
COPY --from=cli /opt/paperflow/dist /opt/paperflow/dist
COPY --from=cli /opt/paperflow/node_modules /opt/paperflow/node_modules
COPY --from=cli /opt/paperflow/package.json /opt/paperflow/package.json
RUN printf '#!/bin/sh\nexec node /opt/paperflow/dist/cli.mjs "$@"\n' > /usr/local/bin/paperflow && chmod +x /usr/local/bin/paperflow
COPY --from=typst /usr/local/bin/typst /usr/local/bin/typst
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json pnpm-workspace.yaml astro.config.mjs tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
COPY public ./public
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh && mkdir -p /output && chown -R node:node /app /output
USER node
VOLUME ["/study"]
EXPOSE 8080
ENTRYPOINT ["entrypoint.sh"]
CMD ["serve"]
