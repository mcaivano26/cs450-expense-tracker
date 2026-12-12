# Frontend image (multi-stage).
#   build:   installs dependencies, type-checks and bundles the React app into dist/
#   runtime: nginx serves the static files and forwards /api/* to the backend container
# The Vite dev server is for local development only (npm run dev); this image is what Compose runs.

# ---------- Stage 1: build ----------
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# ---------- Stage 2: runtime ----------
FROM nginx:1.27-alpine AS runtime
# nginx fills in ${API_UPSTREAM} from the environment when the container starts.
ENV API_UPSTREAM=http://api:4002
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
