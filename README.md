# ibaque-infra

Infraestructura transversal de **IbaQué?**: una API (Fastify + Drizzle + PostgreSQL), un panel de administración (Astro SSR) y el despliegue como código (Docker Compose + Caddy + scripts) que da soporte a **todos los módulos y subdominios** del ecosistema. **La Bitácora** (`https://bitacora.ibaque.org`) es el primer cliente.

## Dominios y arquitectura de plataforma

- **API central:** `https://api.ibaque.org`
- **Panel central:** `https://panel.ibaque.org`
- **Primer módulo (La Bitácora):** `https://bitacora.ibaque.org`

Cada módulo o subdominio consume la misma API con `PUBLIC_API_URL` y enlaza el panel con `PUBLIC_PANEL_URL`; su origen se añade a `ALLOWED_ORIGINS` y, si publica web, su bloque de subdominio se suma a `deploy/Caddyfile`. Sin multi-tenant en esta fase.

**Alcance por módulo:** las cuentas son solo para autores del blog (registro, verificación de correo, aprobación y panel editorial); los lectores solo se suscriben al boletín. La suscripción/boletín nace para La Bitácora y queda como base reutilizable para notificaciones y boletines de programación cultural en módulos futuros.

El mapa de módulos está en [`CAPABILITY-MAP.md`](CAPABILITY-MAP.md) y la especificación de esta base en [`SPEC-infra-core.md`](SPEC-infra-core.md); el plan y checklist de trabajo en [`tasks/plan.md`](tasks/plan.md) y [`tasks/todo.md`](tasks/todo.md).

## Stack

- **`server/`** — API Fastify + Drizzle ORM + PostgreSQL 17 (`@ibaque/server`).
- **`admin/`** — panel Astro SSR (`@ibaque/admin`).
- **`deploy/`** — Compose, Caddy y scripts de provisión/despliegue/respaldo/guardián.
- **`.github/workflows/deploy.yml`** — CI/CD dormido hasta activar `vars.DEPLOY_ENABLED`.

## Estructura

```text
ibaque-infra/
├─ server/                 API, migraciones, scripts y pruebas
│  ├─ src/                 rutas, servicios, db, lib
│  ├─ tests/               pruebas Vitest (requieren PostgreSQL)
│  └─ scripts/             admin:create, backup.sh, restore-check.sh, etc.
├─ admin/                  panel Astro SSR (páginas y acciones)
├─ deploy/
│  ├─ provision.sh         provisión idempotente del VPS (Ubuntu 24.04)
│  ├─ deploy.sh            pull + build + migraciones + up
│  ├─ backup.sh            respaldo diario de PostgreSQL
│  ├─ guardian.sh          métricas del host + avisos de cuota
│  └─ Caddyfile            TLS y proxy para API y panel
├─ docker-compose.yml      db + api + admin + caddy
├─ .env.example            plantilla de entorno del stack
├─ CAPABILITY-MAP.md       módulos del ecosistema
├─ SPEC-infra-core.md      spec de esta base
└─ tasks/                  plan y todo
```

## Variables de entorno

- **`.env` raíz del stack** (copia de `.env.example`; nunca se versiona): `DOMINIO_API`, `DOMINIO_PANEL`, `DB_PASSWORD`, `ALLOWED_ORIGINS`, `PANEL_URL`, `BLOG_URL`, `API_URL`, `SMTP_*`, `GUARDIAN_EMAILS`, `BACKUP_MAX_MB` y, opcionalmente, `GUARDIAN_OCI`/`OCI_*`.
- **`server/.env`** (copia de `server/.env.example`; nunca se versiona): `DATABASE_URL=postgres://ibaque:...@127.0.0.1:5432/ibaque_infra`, `PORT`, `HOST`, `ALLOWED_ORIGINS`, `PANEL_URL`, `BLOG_URL`, `API_URL`, `BACKUP_DIR=/var/backups/ibaque`, `SMTP_*`, `GUARDIAN_EMAILS`.
- **`admin/`** usa `API_URL` (por defecto `http://127.0.0.1:3000`).

Cookies de sesión: `ibaque_session` (API y panel). Base de datos: usuario `ibaque`, base `ibaque_infra`.

## Desarrollo local

> En Windows usar `cmd /c npm …` (no `npm.ps1`).

**API** (terminal 1):

```powershell
cd server
npm ci
npm run db:migrate
npm run dev                 # http://127.0.0.1:3000 (GET /health)
npm run validate            # typecheck + lint + tests (requiere PostgreSQL)
```

**Panel** (terminal 2, con la API corriendo):

```powershell
cd admin
npm ci
npm run dev                 # http://localhost:4321
npm run validate            # astro check + eslint + build SSR
```

- Crear administrador: `ADMIN_PASSWORD=... npm run admin:create -- correo@ejemplo.com "Nombre Apellido"`.
- Cambiar contraseña (revoca sesiones): `ADMIN_PASSWORD=... npm run admin:password -- correo@ejemplo.com`.
- Respaldo local: `bash server/scripts/backup.sh`; ensayo de restauración: `bash server/scripts/restore-check.sh`.
- Guardián en local: `GUARDIAN_SALIDA=1 bash deploy/guardian.sh` (solo JSON) o `GUARDIAN_LOCAL=1 bash deploy/guardian.sh` (procesa avisos con `npm run guardian`).
- El panel habla con la API por `API_URL`; en el stack Compose usa `http://api:3000`.

**Módulos clientes:** el blog u otro módulo consume la API si define `PUBLIC_API_URL` (p. ej. `$env:PUBLIC_API_URL='http://127.0.0.1:3000'`). La API solo admite orígenes en `ALLOWED_ORIGINS` (por defecto `localhost:4321` y `127.0.0.1:4321`).

## Despliegue (listo como código; aún dormido)

| Pieza | Archivo |
|---|---|
| Stack: Caddy + API + panel + PostgreSQL | `docker-compose.yml` |
| TLS automático (Let's Encrypt; internos en ensayo local) | `deploy/Caddyfile` |
| Provisión del VPS (ufw, Docker, usuario `ibaque`, cron, logrotate) | `deploy/provision.sh` |
| Despliegue (pull + build + migraciones + up) | `deploy/deploy.sh` |
| Respaldo diario 03:00 (retención 14 días + tope de tamaño) | `deploy/backup.sh` |
| Guardián de cuota cada hora (métricas + avisos) | `deploy/guardian.sh` |
| CI/CD (dormido hasta `DEPLOY_ENABLED=true`) | `.github/workflows/deploy.yml` |
| Variables por entorno | `.env.example` → `.env` |

Rutas y recursos del servidor: repo en `/opt/ibaque-infra`, respaldos en `/var/backups/ibaque`, estado en `/var/lib/ibaque`, logs `/var/log/ibaque-*.log`, cron `/etc/cron.d/ibaque-*`, namespace OCI `ibaque_guardian`.

El workflow de GitHub Actions solo actúa si `vars.DEPLOY_ENABLED == 'true'`; requiere los secretos `SSH_HOST`, `SSH_KEY` y `SSH_USER` (opcional, por defecto `root`), y ejecuta `bash /opt/ibaque-infra/deploy/deploy.sh`. **No activar el despliegue ni tocar DNS/servidor sin aprobación.**

## Límites de esta base

- No incluye la web corporativa ni `DOMINIO_WEB`.
- No incluye multi-tenant ni módulos concretos futuros: `identity`, `digest`, `deploy-vps`, `blog-integration`, `local-tools`, `content-utils`, `agent-setup`, `xr-projects` se construirán encima (ver `CAPABILITY-MAP.md`).
- Sin secretos versionados: `.env`, `server/.env`, `node_modules`, `dist` y `server/backups` están ignorados.
