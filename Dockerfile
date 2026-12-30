# ChromAI V4.0 — Production Container Image for Google Cloud Run
FROM node:22-slim AS base

# Install Chromium and scientific/Arabic fonts for deterministic server-side A4 PDF reports
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium \
    fonts-dejavu-core \
    fonts-noto-core \
    fonts-ibm-plex \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV PORT=8080
ENV CHROMIUM_PATH=/usr/bin/chromium

WORKDIR /app

# Install production & build dependencies
COPY package.json bun.lock* ./
RUN npm install --no-audit --no-fund

# Copy source and build frontend bundle
COPY . .
RUN npm run build

# Ensure private storage & backup directories exist outside dist/ and are owned by non-root user
RUN groupadd -r chromai && useradd -r -g chromai -m chromai \
  && mkdir -p /app/storage/private /app/backups/db-snapshots \
  && chown -R chromai:chromai /app

USER chromai
EXPOSE 8080

CMD ["npx", "tsx", "server.ts"]
