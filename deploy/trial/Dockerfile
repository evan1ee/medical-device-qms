# One image for the screens, the API and the nightly jobs. Build it from the repository's root (see docs/installation.md).
FROM node:22-trixie-slim AS build
WORKDIR /qms
COPY . .
RUN npm ci && NEXT_TELEMETRY_DISABLED=1 npm run build && find apps packages -path '*/.next/cache' -prune -exec rm -rf {} + \
  && rm -rf node_modules apps/*/node_modules packages/*/node_modules packages/contexts/*/node_modules \
  && npm ci --omit=dev -w @qms/api -w @qms/worker -w @qms/web

FROM node:22-trixie-slim
# Chromium makes the PDFs, and Chinese in them needs the Noto font. pg_dump must not be older than the database, which is PostgreSQL 17.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates chromium fonts-noto-cjk postgresql-client-17 && rm -rf /var/lib/apt/lists/*
WORKDIR /qms
COPY --from=build /qms/package.json ./
COPY --from=build /qms/node_modules ./node_modules
COPY --from=build /qms/apps ./apps
COPY --from=build /qms/packages ./packages
COPY --from=build /qms/db/migrations ./db/migrations
# Set by build.sh, so that an installation can be matched with its test evidence.
ARG QMS_COMMIT=
ENV QMS_COMMIT=$QMS_COMMIT NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
USER node
