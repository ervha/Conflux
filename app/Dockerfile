FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY mcp-server/package.json mcp-server/package-lock.json ./mcp-server/
RUN npm ci --prefix mcp-server
COPY . .
RUN npm run build:mcp:http

FROM node:24-bookworm-slim AS runtime
WORKDIR /app/mcp-server
ENV NODE_ENV=production
COPY mcp-server/package.json mcp-server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/mcp-server/dist ./dist
USER node
CMD ["npm", "start"]
