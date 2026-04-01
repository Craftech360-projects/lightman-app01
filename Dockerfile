# ─── Stage 1: Install dependencies ───
FROM node:20-alpine AS deps

WORKDIR /app

# Copy root + workspace package files
COPY package.json ./
COPY server/package.json server/package-lock.json* server/
COPY admin/package.json admin/package-lock.json* admin/
COPY display/package.json display/package-lock.json* display/
COPY docs/package.json docs/package-lock.json* docs/

# Install all workspace dependencies
RUN cd server && npm ci --ignore-scripts \
 && cd ../admin && npm ci --ignore-scripts \
 && cd ../display && npm ci --ignore-scripts \
 && cd ../docs && npm ci --ignore-scripts

# ─── Stage 2: Build everything ───
FROM node:20-alpine AS builder

WORKDIR /app

# Copy deps from stage 1
COPY --from=deps /app .

# Copy source code
COPY server/ server/
COPY admin/ admin/
COPY display/ display/
COPY docs/ docs/
COPY demo-media/ demo-media/

# Build server (TypeScript → dist/)
RUN cd server && npm run build

# Build admin UI (Vite → dist/)
RUN cd admin && npm run build

# Build display app (Vite → dist/)
RUN cd display && npm run build

# Build docs (VitePress → .vitepress/dist/)
RUN cd docs && npm run build

# ─── Stage 3: Production runner ───
FROM node:20-alpine AS runner

# `tini` is in Alpine's community repo; add it explicitly for this install.
RUN ALPINE_MINOR="$(cut -d. -f1,2 /etc/alpine-release)" \
 && apk add --no-cache \
    --repository "https://dl-cdn.alpinelinux.org/alpine/v${ALPINE_MINOR}/community" \
    tini

# Create non-root user
RUN addgroup -g 1001 -S lightman && \
    adduser -S lightman -u 1001 -G lightman

WORKDIR /app

ENV NODE_ENV=production

# Copy compiled server + production deps
COPY --from=deps /app/server/node_modules server/node_modules
COPY --from=builder /app/server/dist server/dist
COPY --from=builder /app/server/package.json server/

# Copy migrations + seeds + knexfile (Knex runs via tsx at runtime)
COPY --from=builder /app/server/migrations server/migrations
COPY --from=builder /app/server/src/lib/knexfile.ts server/src/lib/knexfile.ts
COPY --from=builder /app/server/seeds server/seeds

# Copy built static assets
COPY --from=builder /app/admin/dist admin/dist
COPY --from=builder /app/display/dist display/dist
COPY --from=builder /app/docs/.vitepress/dist docs/.vitepress/dist
COPY --from=builder /app/demo-media demo-media

# Install tsx for migrations (needed at runtime)
RUN cd server && npm install tsx --save-prod

# Set ownership and switch to non-root user
RUN chown -R lightman:lightman /app
USER lightman

EXPOSE 3401

# Use tini for proper signal handling
ENTRYPOINT ["/sbin/tini", "--"]

# Run migrations + seeds then start server
CMD ["sh", "-c", "cd server && NODE_OPTIONS='--import tsx' npx knex migrate:latest --knexfile src/lib/knexfile.ts && NODE_OPTIONS='--import tsx' npx knex seed:run --knexfile src/lib/knexfile.ts && node dist/index.js"]
