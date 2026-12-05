FROM node:22-slim AS build
WORKDIR /app
COPY package*.json ./
COPY scripts/check-folder.mjs ./scripts/check-folder.mjs
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
COPY scripts/check-folder.mjs ./scripts/check-folder.mjs
RUN npm ci --omit=dev
COPY --from=build /app/dist/web ./dist/web
COPY --from=build /app/server ./server
COPY --from=build /app/shared ./shared
COPY --from=build /app/tsconfig.json ./tsconfig.json
EXPOSE 8080
CMD ["npx", "tsx", "server/index.ts"]
