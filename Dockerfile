# ------------------------------------------------------------
# Docker image chạy NeonWhale API reseller (Node.js + SQLite)
# ------------------------------------------------------------
FROM node:22-alpine

WORKDIR /app

# Cài deps (sql.js WASM - không cần compiler)
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund

# Copy source
COPY . .

ENV NODE_ENV=production
ENV PORT=3000
# VietQR, SePay, Google OAuth ... cấu hình qua biến môi trường khi deploy

EXPOSE 3000

# Healthcheck endpoint /health (server tự trả)
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/health || exit 1

CMD ["node", "server.js"]
