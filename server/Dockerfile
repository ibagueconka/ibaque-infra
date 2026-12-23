# Imagen de la API de ibaque-infra (plataforma IbaQué?) (Fase 5).
# Etapa 1: compilar TypeScript a dist/.
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json drizzle.config.ts ./
COPY src ./src
RUN npm run build

# Etapa 2: runtime. Se conservan los devDependencies porque en el servidor se
# usan `db:migrate` (drizzle-kit) y `admin:create`/`admin:password` (tsx).
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
# Nota: todavía sin NODE_ENV=production, para que `npm ci` instale también los
# devDependencies (drizzle-kit para db:migrate y tsx para admin:create).
RUN npm ci
ENV NODE_ENV=production
COPY --from=build /app/dist ./dist
COPY tsconfig.json tsconfig.build.json drizzle.config.ts ./
COPY src ./src
COPY scripts ./scripts
EXPOSE 3000
# Las variables de entorno llegan por docker-compose (no hay .env en la imagen).
CMD ["node", "dist/index.js"]
