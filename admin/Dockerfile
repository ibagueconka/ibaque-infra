# Imagen del panel de administración de ibaque-infra (plataforma IbaQué?) (Fase 5).
# Etapa 1: build SSR de Astro (output: server, adaptador @astrojs/node).
FROM node:22-slim AS build
WORKDIR /app
# Dominio del panel para security.allowedDomains (llega de docker-compose).
ARG DOMINIO_PANEL=panel.localhost
ENV DOMINIO_PANEL=$DOMINIO_PANEL
COPY package.json package-lock.json ./
RUN npm ci
COPY astro.config.mjs tsconfig.json ./
COPY src ./src
RUN npm run build

# Etapa 2: runtime solo con dependencias de producción (astro incluido).
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
EXPOSE 8081
# API_URL (lado servidor) y puerto llegan por docker-compose.
CMD ["node", "./dist/server/entry.mjs"]
