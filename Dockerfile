FROM node:22-bookworm-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1 PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

FROM base AS browsers
RUN npx --yes playwright@1.65.1 install chromium

FROM base AS builder
COPY package.json package-lock.json .npmrc ./
COPY prisma ./prisma
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM base AS runner
LABEL org.opencontainers.image.title="SRK Document Desk"
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 STORAGE_LOCAL_PATH=/app/storage
RUN npx --yes playwright@1.65.1 install-deps chromium && rm -rf /root/.npm /var/lib/apt/lists/*
COPY --from=browsers /ms-playwright /ms-playwright
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/prisma ./prisma
COPY --from=builder --chown=node:node /app/scripts ./scripts
COPY --from=builder --chown=node:node /app/src ./src
COPY --from=builder --chown=node:node /app/tsconfig.json ./tsconfig.json
COPY --chown=node:node deploy/entrypoint.sh ./entrypoint.sh
RUN mkdir -p /app/storage && chown node:node /app/storage && chmod 700 /app/storage && chmod 755 ./entrypoint.sh
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["./entrypoint.sh"]
