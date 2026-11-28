FROM node:22-bookworm-slim
ENV CHROMIUM_NO_SANDBOX=true NODE_ENV=production PUPPETEER_SKIP_DOWNLOAD=true CHROMIUM_PATH=/usr/bin/chromium WHATSAPP_BRIDGE_HOST=0.0.0.0 WHATSAPP_SESSION_PATH=/data
WORKDIR /bridge
RUN apt-get update && apt-get install -y --no-install-recommends chromium ca-certificates tini && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY bridge.mjs live-client.mjs server.mjs ./
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3010
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "server.mjs"]
