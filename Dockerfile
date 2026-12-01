FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json ./
RUN --mount=type=secret,id=npm_ca \
    if [ -f /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi \
    && npm ci --no-audit --no-fund

COPY next.config.ts tsconfig.json ./
COPY app/ app/
COPY public/ public/
COPY scripts/ scripts/
COPY prototype/memory-forest-v0.1/index.html prototype/memory-forest-v0.1/index.html
COPY prototype/memory-forest-v0.1/src/ prototype/memory-forest-v0.1/src/
RUN npm run build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone/ ./
USER node
EXPOSE 3000
CMD ["node", "server.js"]
