# Build from the repository root:
#   docker build -f backend/Dockerfile -t chat-backend .
# The build needs both /shared and /backend.

FROM node:22-alpine AS build
WORKDIR /app
COPY shared ./shared
RUN cd shared && npm ci --no-audit --no-fund 2>/dev/null || (cd shared && npm install --no-audit --no-fund) ; cd /app/shared && npm run build

COPY backend ./backend
RUN cd /app/backend && (npm ci --no-audit --no-fund || npm install --no-audit --no-fund) && npx prisma generate && npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/shared /app/shared
COPY --from=build /app/backend/node_modules /app/backend/node_modules
COPY --from=build /app/backend/dist /app/backend/dist
COPY --from=build /app/backend/package.json /app/backend/package.json
COPY backend/prisma /app/backend/prisma
COPY backend/docker-entrypoint.sh /app/backend/docker-entrypoint.sh
RUN chmod +x /app/backend/docker-entrypoint.sh && mkdir -p /app/backend/uploads
WORKDIR /app/backend
EXPOSE 4000
ENTRYPOINT ["./docker-entrypoint.sh"]
