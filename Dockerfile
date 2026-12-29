# The API as a container image (Phase 3: Azure Container Apps).
# Build: docker build -t broker-crm-api .   Run: docker run -p 8080:8080 broker-crm-api
# Settings come from the host as environment variables (see server/index.ts); no secrets are in the image.

# 1. Build the server to plain JavaScript (needs the dev tools).
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig*.json ./
COPY scripts/build-server.mjs scripts/
COPY server server
COPY shared shared
# The server shares these with the browser app (dashboard figures, formatting).
COPY src/types.ts src/
COPY src/lib src/lib
RUN npm run build:server

# 2. Run it with production packages only.
FROM node:22-alpine
WORKDIR /app
# Sydney time, so "today" on the server is the brokerage's day (hosts run on UTC, 10-11 hours behind).
ENV NODE_ENV=production PORT=8080 TZ=Australia/Sydney
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
# Owned by the unprivileged user, so PGlite can create dist-server/.data when there is no DATABASE_URL.
COPY --from=build --chown=node:node /app/dist-server dist-server
USER node
EXPOSE 8080
CMD ["node", "--enable-source-maps", "dist-server/index.js"]
