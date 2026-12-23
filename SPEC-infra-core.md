# Spec: `infra-core` — Base de `ibagueconka/ibaque-infra`

## Objective

Crear la base local de **`ibagueconka/ibaque-infra`** como copia física de
`ccd-infra` adaptada a **IbaQué?** como **plataforma transversal de todos sus
módulos y subdominios** (La Bitácora como primer cliente), lista para
construir encima los módulos `identity`, `digest`, `deploy-vps` y los futuros
módulos del ecosistema.

Qué entra:
- Estructura `server/` (API Fastify + Drizzle + PostgreSQL), `admin/` (panel
  Astro SSR) y `deploy/` (Compose, Caddy, scripts).
- **Arquitectura de plataforma:** una API y un panel centrales compartidos por
  todos los módulos; cada sitio/subdominio consume la API con
  `PUBLIC_API_URL` / `PUBLIC_PANEL_URL` y se habilita en `ALLOWED_ORIGINS`;
  Caddy queda listo para añadir los bloques de módulos nuevos. La base no
  incluye multi-tenant ni módulos concretos futuros.
- **Módulos con alcance propio:** las cuentas de autor, normas/manifiesto y
  panel editorial son del blog y no se generalizan a otros módulos; la
  suscripción/boletín nace para La Bitácora y se diseña reutilizable para
  notificaciones y boletines de programación cultural.
- Renombrado técnico transversal con prefijo `ibaque_*`: paquetes, base de
  datos, usuario, rutas del servidor, logs, cron, workflow, cookie de sesión y
  namespace OCI; textos visibles con marca paraguas IbaQué? (y La Bitácora en
  lo específico del blog); README/AGENTS propios.
- Dominios en plantillas `.env`: API en `api.ibaque.org`, panel en
  `panel.ibaque.org` y primer módulo en `https://bitacora.ibaque.org`.
- Caddy/Docker **solo** con API y panel: se elimina el bloque del sitio
  corporativo (`DOMINIO_WEB`, `/var/www/ccd-site`, `ccd-site`).
- Se eliminan los datos y scripts exclusivos de CCD (autores semilla,
  autor institucional, backups locales, docs corporativos, secretos).

Qué NO entra (otros módulos):
- Reescribir las normas de uso / manifiesto de autores y los textos legales
  completos (`identity`).
- Cambiar el comportamiento del boletín o añadir double opt-in (`digest`).
- Runbook propio de operación y provisión real (`deploy-vps`).
- Tocar el repo original `ccd-infra`, el blog `bitacora`, `IbaQue` o cualquier
  repo de `culturaydesarrollo`.
- Implementar módulos o subdominios futuros concretos, multi-tenant, cuentas
  genéricas para otros módulos o cuentas de lector (solo suscripción al
  boletín).
- Desplegar, crear el repo remoto o hacer push sin aprobación expresa.

**Éxito:** el repo existe en local con build y checks base en verde, sin
referencias a Cultura y Desarrollo / CCD en código, configuración ni plantillas,
sin secretos copiados, con nombres técnicos genéricos `ibaque_*` y la
plataforma lista para alojar La Bitácora y futuros módulos/subdominios.

## Tech Stack

- Node.js >= 22 (en esta máquina: Node 26).
- **Server:** Fastify 5, Drizzle ORM, PostgreSQL 17, zod, argon2, nodemailer,
  @fastify/cookie, @fastify/multipart, @fastify/rate-limit; TypeScript, ESLint,
  Vitest.
- **Admin:** Astro 7 SSR con `@astrojs/node`, TypeScript, ESLint, `astro check`.
- **Deploy:** Docker Compose (db + api + admin + caddy), Caddy 2, Bash, GitHub
  Actions (workflow dormido hasta `DEPLOY_ENABLED=true`).

## Commands

En Windows PowerShell, `npm.ps1` está bloqueado: usar siempre `cmd /c npm …`.

```bash
# Server (carpeta server/)
cmd /c npm run typecheck     # tsc --noEmit
cmd /c npm run lint          # eslint .
cmd /c npm run test          # vitest run (requiere PostgreSQL local)
cmd /c npm run validate      # typecheck + lint + test

# Admin (carpeta admin/)
cmd /c npm run check         # astro check
cmd /c npm run lint          # eslint .
cmd /c npm run build         # build SSR
cmd /c npm run validate      # check + lint + build

# Comprobación de marca (raíz del repo)
git grep -n -i -E "culturaydesarrollo|cultura y desarrollo|corporaci[oó]n|ccd" -- . ":!package-lock.json"
```

## Project Structure

```
ibaque-infra/
├── CAPABILITY-MAP.md        # mapa aprobado de módulos
├── SPEC-*.md                # specs por módulo (versionadas)
├── README.md                # qué es, stack, comandos, estructura (propio)
├── AGENTS.md                # reglas de proyecto y marca (propio)
├── .env.example             # variables raíz (dominios, DB_PASSWORD, SMTP...)
├── .gitignore
├── docker-compose.yml       # db + api + admin + caddy (sin sitio corporativo)
├── .github/workflows/deploy.yml   # dormido vía DEPLOY_ENABLED
├── server/
│   ├── src/                 # app, rutas, servicios, lib, db (schema + migraciones)
│   ├── scripts/             # admin:create, admin:password, emails, newsletter, guardian...
│   ├── tests/               # suites Vitest
│   ├── .env.example
│   ├── package.json         # name @ibaque/server
│   └── Dockerfile
├── admin/
│   ├── src/                 # páginas y acciones SSR, layouts, estilos
│   ├── package.json         # name @ibaque/admin
│   └── Dockerfile
└── deploy/                  # Caddyfile, provision.sh, deploy.sh, backup.sh, guardian.sh
```

**No se copia de `ccd-infra`:** `.git`, `node_modules`, `dist`, `.astro`,
`server/backups`, `.env`, `server/.env`, `docs/` (plan/runbook/sesiones de CCD),
`server/scripts/seed-autores.ts` y `server/scripts/seed-autor-institucional.ts`
(y su script `admin:seed-autores` de `server/package.json`).

## Code Style

Se conserva el estilo existente del código copiado: TypeScript ESM, 2 espacios,
comillas dobles, punto y coma, identificadores y mensajes de dominio en español,
validación con zod y comentarios que explican el porqué.

```ts
// server/src/routes/subscribe.ts — ejemplo de estilo esperado
app.post("/api/subscribe", { ...limiter(5) }, async (request, reply) => {
  const parsed = subscribeSchema.safeParse(request.body);
  if (!parsed.success) return sendValidationError(reply, parsed.error);
  // ...
});
```

Convenciones de marca:
- **IbaQué?** con Q mayúscula es la marca paraguas y el nombre de la
  plataforma/panel; **La Bitácora** es el primer módulo/blog.
- Cero «Cultura y Desarrollo», «Corporación», «ccd» o
  «culturaydesarrollo» en código, configuración, plantillas y textos del panel.
- Voz discreta: evitar descubre / vive / experimenta / el mejor / mágico.

## Testing Strategy

- **Server:** suites Vitest existentes en `server/tests/` contra PostgreSQL
  local. En esta máquina no hay WSL Ubuntu, Docker ni PostgreSQL instalados:
  `typecheck` y `lint` corren siempre; `test`/`validate` completo requiere
  levantar PostgreSQL 17 (instalación local o WSL/Docker) antes de declararlo
  en verde.
- **Admin:** `astro check`, `eslint` y build SSR deben pasar sin claves reales.
- **Marca/estructura:** `git grep` de referencias CCD debe dar 0 en
  `server/src`, `admin/src`, `deploy`, `.env.example`, `docker-compose.yml`,
  `.github/workflows`, `README.md` y `AGENTS.md`.
- **Secretos:** `.env` y `server/.env` no existen en el repo ni en el índice;
  `.env.example` solo contiene marcadores.
- Commit gate: `typecheck` + `lint` en server, `validate` en admin y grep de
  marca en 0. Tests del server en verde cuando haya PostgreSQL.

## Boundaries

- **Always:** validar antes de commitear; seguir la marca IbaQué? / La Bitácora;
  commits atómicos y convencionales en español; mantener `.env*` reales fuera
  de git; explicar el porqué en el mensaje de commit.
- **Ask first:** añadir/actualizar dependencias; cambiar esquema o migraciones;
  revertir o ampliar la limpieza de scripts CCD; crear repo remoto y hacer push;
  activar el workflow de deploy o tocar secretos de Actions.
- **Never:** copiar `.env`, `server/.env`, SMTP keys, backups o tokens de CCD;
  versionar `node_modules/`, `dist/`, `.astro/` o `server/backups/`; incluir la
  web corporativa (`DOMINIO_WEB`, `/var/www/ccd-site`); modificar `ccd-infra`
  original ni repos de `culturaydesarrollo`.

## Assumptions

1. Nombres técnicos con prefijo transversal `ibaque` (aprobados): paquetes
   `@ibaque/server` y `@ibaque/admin`; proyecto Compose `ibaque-infra`; usuario
   y base PostgreSQL `ibaque` / `ibaque_infra`; ruta `/opt/ibaque-infra`;
   usuario de sistema y prefijo de logs/cron `ibaque`; backups en
   `/var/backups/ibaque`; estado `/var/lib/ibaque`; cookie de sesión
   `ibaque_session`; namespace OCI `ibaque_guardian`.
2. Plataforma transversal: API y panel centrales para todo IbaQué?; La
   Bitácora es el primer cliente. Cada módulo nuevo se conecta a la misma API
   y se añade a CORS; Caddy suma su subdominio cuando exista. La autoría y el
   panel editorial son del blog; la suscripción puede reutilizarse para
   notificaciones y boletines de programación cultural.
3. Dominios centrales aprobados: `api.ibaque.org` y `panel.ibaque.org`;
   La Bitácora queda en `https://bitacora.ibaque.org`.
4. `DOMINIO_WEB` desaparece por completo (no hay web corporativa).
5. Los textos visibles del panel usan la marca paraguas IbaQué?; los flujos
   legales/editoriales de autores y manifiesto se rebautizan en `infra-core` y
   su redacción definitiva se revisa en `identity`.
6. La documentación de CCD no se copia; `README.md` y `AGENTS.md` se escriben
   nuevos para `ibaque-infra`.
7. El repo se inicializa con `git init -b main`; el remoto
   `github.com/ibagueconka/ibaque-infra` se crea solo tras aprobar y validar.

## Open Questions

- Ninguna bloqueante: dominios centrales, nombres `ibaque_*` y PostgreSQL
  local aprobados. La spec queda lista para implementar `infra-core`.
