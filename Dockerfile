# The site runs as a Node server (the map's pins come from a server route), not a static site.
# Set AIRTABLE_TOKEN and AIRTABLE_BASE_ID in the host's environment; they're read at runtime.

FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
# Listen on every interface, so the host's proxy can reach the server inside the container.
# The host can override PORT
ENV HOST=0.0.0.0
ENV PORT=4321
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
# Drop from root to the unprivileged user the base image already provides
USER node
EXPOSE 4321
CMD ["node", "./dist/server/entry.mjs"]
