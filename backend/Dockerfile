# Backend API image (multi-stage).
#   build:   installs every dependency, generates the Prisma client and compiles TypeScript to dist/
#   runtime: only production dependencies + dist/ + prisma/ (migrations), run as the non-root "node" user
# Node 22 matches CI (Vitest 5 needs Node 22.12+).

# ---------- Stage 1: build ----------
FROM node:22-alpine AS build
# Prisma's engines need OpenSSL on Alpine.
RUN apk add --no-cache openssl
WORKDIR /app

# Install first (cached until package*.json changes), then copy the source.
COPY package*.json ./
RUN npm ci

COPY . .
RUN npx prisma generate \
 && npm run build \
 # Drop dev-only packages (TypeScript, ESLint, Vitest, ...). The generated Prisma client stays.
 && npm prune --omit=dev

# ---------- Stage 2: runtime ----------
FROM node:22-alpine AS runtime
RUN apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production \
    PORT=4002

COPY --from=build --chown=node:node /app/package*.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/prisma ./prisma
COPY --from=build --chown=node:node /app/dist ./dist

USER node
EXPOSE 4002

# Docker (and Compose) mark the container healthy once the API answers.
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
  CMD wget -qO- http://127.0.0.1:4002/api/health || exit 1

# Apply any new migrations, then start the API.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/index.js"]
