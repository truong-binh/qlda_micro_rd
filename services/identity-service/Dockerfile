# Build context = thư mục gốc dự án (để chép thư viện dùng chung shared/).
#   docker build -f services/identity-service/Dockerfile -t qlda/identity-service .
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app

# 1) Thư viện dùng chung @qlda/shared
COPY shared/package.json shared/package-lock.json ./shared/
RUN cd shared && npm ci --omit=dev --no-audit --no-fund
COPY shared/src ./shared/src

# 2) Mã nguồn service
COPY services/identity-service/package.json services/identity-service/package-lock.json ./services/identity-service/
RUN cd services/identity-service && npm ci --omit=dev --no-audit --no-fund
COPY services/identity-service/src ./services/identity-service/src

WORKDIR /app/services/identity-service
USER node
ENV PORT=4001
EXPOSE 4001
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5   CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/server.js"]
