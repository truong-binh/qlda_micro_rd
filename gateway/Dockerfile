# Build context = thư mục gốc dự án.
#   docker build -f gateway/Dockerfile -t qlda/api-gateway .
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app

COPY shared/package.json shared/package-lock.json ./shared/
RUN cd shared && npm ci --omit=dev --no-audit --no-fund
COPY shared/src ./shared/src

COPY gateway/package.json gateway/package-lock.json ./gateway/
RUN cd gateway && npm ci --omit=dev --no-audit --no-fund
COPY gateway/src ./gateway/src
# Tài liệu OpenAPI của từng service -> Swagger UI tại /api-docs
COPY docs/openapi ./docs/openapi

WORKDIR /app/gateway
USER node
ENV PORT=8080 OPENAPI_DIR=/app/docs/openapi
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/server.js"]
