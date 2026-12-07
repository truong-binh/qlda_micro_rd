# Build context = thư mục gốc dự án (để chép thư viện dùng chung shared/).
#   docker build -f services/project-service/Dockerfile -t qlda/project-service .
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app

# 1) Thư viện dùng chung @qlda/shared
COPY shared/package.json shared/package-lock.json ./shared/
RUN cd shared && npm ci --omit=dev --no-audit --no-fund
COPY shared/src ./shared/src

# 2) Mã nguồn service
COPY services/project-service/package.json services/project-service/package-lock.json ./services/project-service/
RUN cd services/project-service && npm ci --omit=dev --no-audit --no-fund
COPY services/project-service/src ./services/project-service/src

WORKDIR /app/services/project-service
USER node
ENV PORT=4002
EXPOSE 4002
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5   CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/server.js"]
