# Mailflare self-hosted image: Next.js app, SMTP listener, job queues and
# backups in one Node process. Data lives in /data (mount a volume).
FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 MAILFLARE_RUNTIME=node

# better-sqlite3 ships prebuilt binaries for this image; the toolchain is only
# a fallback for platforms without one. git is for downloading the plugins that
# mailflare.config.json lists and Mailflare does not ship (each lives in its own repository).
FROM base AS deps
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ git ca-certificates && rm -rf /var/lib/apt/lists/*
# mailflare.config.json* is optional: the glob matches nothing when there is no list file.
COPY package.json package-lock.json mailflare.config.json* ./
# npm workspaces: npm ci needs every package manifest.
COPY packages ./packages
# Those plugins are downloaded into external/<id> (an npm workspace) before the install,
# so their dependencies are installed and linked like the bundled packages'.
COPY scripts/fetch-plugins.mjs scripts/fetch-plugins-utils.mjs scripts/resolve-plugins-utils.mjs ./scripts/
# A mirror for plugin repositories (default: github.com), for builds that cannot reach GitHub.
ARG MAILFLARE_PLUGIN_REPOSITORY_BASE
ENV MAILFLARE_PLUGIN_REPOSITORY_BASE=$MAILFLARE_PLUGIN_REPOSITORY_BASE
RUN mkdir -p external && node scripts/fetch-plugins.mjs
# npm ci refuses a lock file that does not list a downloaded plugin; npm install adds it.
RUN if [ -n "$(ls -A external)" ]; then npm install --ignore-scripts; else npm ci --ignore-scripts; fi \
	&& npm rebuild better-sqlite3

FROM deps AS build
COPY . .
ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY
ENV NEXT_PUBLIC_TURNSTILE_SITE_KEY=$NEXT_PUBLIC_TURNSTILE_SITE_KEY
# The published image carries every first-party plugin, so `docker pull` never removes a feature.
ARG MAILFLARE_PLUGINS_PRESET=full
ENV MAILFLARE_PLUGINS_PRESET=$MAILFLARE_PLUGINS_PRESET
RUN npm run build:node && rm -rf .next-node/cache

# Production dependencies only. The Workers toolchain arrives as transitive
# dependencies of the Cloudflare adapter and is never loaded here, so it goes.
FROM deps AS prod-deps
RUN npm prune --omit=dev --ignore-scripts \
	&& rm -rf node_modules/wrangler node_modules/miniflare node_modules/workerd node_modules/@cloudflare node_modules/cloudflare node_modules/@aws-sdk node_modules/esbuild node_modules/@esbuild node_modules/typescript

FROM base AS runtime
ENV NODE_ENV=production DATA_DIR=/data PORT=3000 SMTP_INBOUND_PORT=25
COPY --chown=node:node --from=prod-deps /app/node_modules ./node_modules
# node_modules links to the workspace packages and the downloaded plugins (external/ is empty without pins).
COPY --chown=node:node --from=build /app/packages ./packages
COPY --chown=node:node --from=build /app/external ./external
COPY --chown=node:node --from=build /app/.next-node ./.next-node
COPY --chown=node:node --from=build /app/dist ./dist
COPY --chown=node:node --from=build /app/public ./public
COPY --chown=node:node --from=build /app/drizzle ./drizzle
COPY --chown=node:node --from=build /app/package.json /app/next.config.ts ./
COPY --chown=node:node --from=build /app/src/lib/security/headers.ts ./src/lib/security/headers.ts
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000 25
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/setup/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.mjs"]
