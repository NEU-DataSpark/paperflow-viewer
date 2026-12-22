# syntax=docker/dockerfile:1
#
# Paperflow Viewer: attach it to a Paperflow study and read it in a browser.
#   docker build -t paperflow-viewer .
#   docker run --rm -p 8080:8080 -v /path/to/study:/study:ro paperflow-viewer          # serve the site and follow changes in the study
#   docker run --rm -v /path/to/study:/study:ro -v "$PWD/site:/output" paperflow-viewer build   # write a static snapshot to ./site and exit
ARG NODE_VERSION=24

# --- The Paperflow source, taken from its repository rather than npm, so the image can follow an unreleased commit. Pin PAPERFLOW_REF to a tag or a commit for a reproducible image.
# scripts/install-local.sh replaces this stage with a local checkout: `--build-context paperflow-src=<dir>`, where <dir>/paperflow holds the source.
FROM node:${NODE_VERSION}-slim AS paperflow-src
ARG PAPERFLOW_REPO=https://github.com/NEU-DataSpark/paperflow.git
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
  PORT=8080
COPY --from=cli /opt/paperflow/dist /opt/paperflow/dist
COPY --from=cli /opt/paperflow/node_modules /opt/paperflow/node_modules
COPY --from=cli /opt/paperflow/package.json /opt/paperflow/package.json
RUN printf '#!/bin/sh\nexec node /opt/paperflow/dist/cli.mjs "$@"\n' > /usr/local/bin/paperflow && chmod +x /usr/local/bin/paperflow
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
