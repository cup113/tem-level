# syntax=docker/dockerfile:1
# Multi-stage Node 24 image. The lexicon is generated at build time from the
# vendored sources, then only the built server, its data and production
# dependencies are copied into the runtime stage.

FROM node:24-alpine AS base
RUN npm install -g pnpm@12.31.0
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm build

FROM base AS prod-deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --prod --frozen-lockfile

FROM base AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000
WORKDIR /app
RUN mkdir -p data sources

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY --from=build /app/data/lexicon.json ./data/lexicon.json
COPY package.json LICENSE NOTICE.md ./
COPY sources/ECDICT.LICENSE ./sources/ECDICT.LICENSE

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT:-3000}/healthz" || exit 1
CMD ["node", "build"]
