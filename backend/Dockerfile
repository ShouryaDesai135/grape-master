FROM node:22-slim

WORKDIR /app

# Copy package manifests first for layer caching
COPY backend/package*.json ./backend/
RUN cd backend && npm ci --omit=dev

# Copy backend source, knowledge base data, and trained TF.js model
COPY backend ./backend
COPY data ./data
COPY model ./model

WORKDIR /app/backend
RUN mkdir -p uploads data && chown -R node:node /app

USER node

ENV NODE_ENV=production
ENV PORT=5000

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://localhost:5000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]
