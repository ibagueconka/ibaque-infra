# Implementation Plan: `infra-core` — Base de `ibagueconka/ibaque-infra`

## Overview

Crear en local la base de `ibaque-infra` a partir de una copia física de
`ccd-infra`, adaptada a **IbaQué?** como **plataforma transversal de todos sus
módulos y subdominios** (La Bitácora como primer cliente): nombres técnicos
genéricos `ibaque_*`, API y panel centrales, dominios propios, sin referencias
a Cultura y Desarrollo, sin la web corporativa, sin secretos ni datos semilla
de CCD, y con validación local en verde (incluido PostgreSQL local para los
tests del servidor).

## Architecture Decisions

- **Copia física sin historial CCD:** `git init -b main`; el original
  `ccd-infra` no se toca. Se excluyen `node_modules`, `dist`, `.astro`, `.env`,
  `server/.env`, `server/backups`, `docs/` y los seeds de autores CCD.
- **Nombres técnicos aprobados:** paquetes `@ibaque/server` y
  `@ibaque/admin`; Compose `ibaque-infra`; PostgreSQL usuario/BD
  `ibaque` / `ibaque_infra`; ruta `/opt/ibaque-infra`; usuario de sistema
  y prefijos de logs/cron `ibaque`; backups `/var/backups/ibaque`; estado
  `/var/lib/ibaque`; cookie `ibaque_session`; namespace OCI
  `ibaque_guardian`.
- **Plataforma multi-módulo:** una sola API y un solo panel centrales dan
  soporte a todos los módulos/subdominios de Ibaqué?. La Bitácora es el primer
  cliente (consume la API vía `PUBLIC_API_URL`, enlaza `PUBLIC_PANEL_URL` y su
  origen figura en `ALLOWED_ORIGINS`); los módulos futuros se añaden a CORS y,
  si publican web, como bloque nuevo en Caddy. Sin multi-tenant en esta fase.
  Cada módulo conserva su dominio: autoría y panel editorial son del blog; la
  suscripción/boletín puede reutilizarse para notificaciones y boletines de
  programación cultural.
- **Dominios centrales (aprobados):** `api.ibaque.org`, `panel.ibaque.org`;
  primer módulo en `https://bitacora.ibaque.org` (`ALLOWED_ORIGINS` y
  `BLOG_URL` apuntan a la Bitácora).
- **Sin web corporativa:** se elimina `DOMINIO_WEB`, el bloque de Caddy y el
  volumen `/var/www/ccd-site`; Caddy solo publica API y panel.
- **Legal en dos pasos:** en `infra-core` se sustituyen títulos y referencias
  de marca en normas/manifiesto para dejar cero rastros de CCD; la redacción
  editorial definitiva se revisa en `identity`.
- **PostgreSQL local:** el usuario confirmó instalarlo en esta máquina
  (no hay WSL Ubuntu, Docker ni PostgreSQL) para correr los tests del server.
- **Sin remoto todavía:** se hace commit local al cerrar; crear repo en GitHub
  y pushear queda para aprobación tras el checkpoint final.

## Task List

### Phase 1: Base y rebranding de código

- [x] **Task 1: Copiar base limpia y `git init`** (M)
  - Copiar `ccd-infra` → `ibaque-infra` excluyendo `.git`, `node_modules`,
    `dist`, `.astro`, `.env`, `server/.env`, `server/backups`, `docs/`,
    `server/scripts/seed-autores.ts` y `seed-autor-institucional.ts`.
  - Conservar `CAPABILITY-MAP.md`, `SPEC-infra-core.md` y `tasks/`.
  - `git init -b main`; verificar que `.env*` y artefactos quedan ignorados.
  - Depende de: — · Archivos: copia completa del árbol permitido.
  - Verificar: `git status --short` no muestra `.env`, `node_modules`,
    `dist`, `.astro` ni `backups`; `ccd-infra` sin cambios.

- [x] **Task 2: Server — identidad técnica y marca en código** (M)
  - `server/package.json`: `name: "@ibaque/server"`, descripción propia y
    quitar script `admin:seed-autores`.
  - `server/src/services/sessions.ts`: cookie `ibaque_session`.
  - `server/src/lib/emailTemplates.ts`: marca base «IbaQué?» (con La Bitácora
    donde el flujo sea del blog) y textos de plantillas sin Corporación.
  - `server/tests/helpers.ts`: cookie `ibaque_session`, boundary
    `----bitacora-`.
  - Depende de: T1 · Archivos: 4.
  - Verificar: grep de marca CCD en esos 4 archivos = 0.

- [x] **Task 3: Server — boletín, suscripción y plantillas .env** (S/M)
  - `server/src/routes/subscribe.ts`: página HTML de baja con marca La Bitácora
    / IbaQué? y enlace a `https://bitacora.ibaque.org`.
  - `server/src/services/newsletter.ts`: cabecera/pie del correo con marca
    propia y enlace de suscripción a la Bitácora (sin Instagram de CCD).
  - `server/.env.example`: `DATABASE_URL` con usuario/BD `ibaque` y
    `ibaque_infra`; ejemplos de dominios `api.ibaque.org`,
    `panel.ibaque.org`, `bitacora.ibaque.org`; `SMTP_FROM` de La
    Bitácora.
  - Depende de: T2 · Archivos: 3.
  - Verificar: grep de marca CCD en esos 3 archivos = 0.

- [x] **Task 4: Admin — cookie, layout y páginas de acceso** (M)
  - `admin/package.json`: `name: "@ibaque/admin"` y descripción propia.
  - `admin/src/lib/api.ts`: `SESSION_COOKIE = "ibaque_session"`.
  - `admin/src/layouts/Admin.astro`, `admin/src/pages/login.astro`,
    `admin/src/pages/solicitar.astro`, `admin/src/pages/verificar.astro`:
    títulos y textos «IbaQué? · Panel» y acceso de autores (La Bitácora como
    primer módulo).
  - Depende de: T2 (cookie compartida) · Archivos: 6.
  - Verificar: grep de marca CCD en esos archivos = 0.

- [x] **Task 5: Admin — páginas legales, sistema y metadatos** (M)
  - `admin/src/pages/manifiesto.astro`, `normas-de-uso.astro`,
    `sistema.astro`, `stats.astro`: sustituir referencias CCD por IbaQué? /
    La Bitácora y URL del blog a `https://bitacora.ibaque.org` (texto legal
    definitivo en `identity`).
  - `admin/Dockerfile`: comentario e imagen de `ibaque-infra`.
  - Actualizar nombres en `admin/package-lock.json` y
    `server/package-lock.json` (`npm install --package-lock-only`).
  - Depende de: T4 · Archivos: 6.
  - Verificar: grep de marca CCD en `admin/src`, `admin/package.json`,
    `server/package.json` = 0.

### Checkpoint A (Tasks 1-5)
- [x] Sin referencias CCD en `server/src`, `server/scripts` pendientes? (se revisan en T6), `admin/src`, `package.json`.
- [x] `git status` limpio de secretos/artefactos.
- [ ] Revisión humana antes de seguir a configuración/deploy.

### Phase 2: Configuración, deploy y docs

- [x] **Task 6: Configuración raíz — Compose, Caddy, `.env.example`, workflow** (M)
  - `docker-compose.yml`: `name: ibaque-infra`, PostgreSQL usuario/BD
    `ibaque`/`ibaque_infra`, `DATABASE_URL` acorde; quitar `DOMINIO_WEB`
    del servicio Caddy y el volumen `/var/www/ccd-site`.
  - `deploy/Caddyfile`: dejar solo `DOMINIO_API` y `DOMINIO_PANEL`; quitar
    bloque y comentarios del sitio corporativo.
  - `.env.example`: dominios centrales `api.ibaque.org`,
    `panel.ibaque.org`; `ALLOWED_ORIGINS` con `https://bitacora.ibaque.org` y
    comentario para añadir los orígenes de módulos futuros; `PANEL_URL`,
    `BLOG_URL`, `API_URL` y `SMTP_FROM` propios; eliminar `DOMINIO_WEB`.
  - `.github/workflows/deploy.yml`: ruta `/opt/ibaque-infra/deploy/deploy.sh`.
  - Depende de: — · Archivos: 4.
  - Verificar: grep CCD en esos 4 = 0; YAML/Compose revisados.

- [x] **Task 7: Scripts de deploy — provisión, despliegue, respaldo, guardián** (M)
  - `deploy/provision.sh`: `REPO_URL` de `ibagueconka/ibaque-infra`, `DIR`
    `/opt/ibaque-infra`, usuario/grupo `ibaque`, logrotate y cron con
    prefijo `ibaque`, `/var/backups/ibaque`, `/var/lib/ibaque`, quitar
    creación de `/var/www/ccd-site`, chequeo de `.env` con dominio propio.
  - `deploy/deploy.sh`: ruta y mensajes `ibaque-infra`.
  - `deploy/backup.sh`, `deploy/guardian.sh`: BD `ibaque_infra`, usuario
    `ibaque`, rutas y namespace OCI `ibaque_guardian`.
  - `server/scripts/backup.sh`, `server/scripts/restore-check.sh`:
    `ibaque_infra` / `ibaque` y prefijo de dumps.
  - Depende de: T6 · Archivos: 6.
  - Verificar: `bash -n` en cada script (Git Bash) y grep CCD = 0.

- [x] **Task 8: Documentación propia (`README.md`, `AGENTS.md`)** (S)
  - `README.md`: qué es `ibaque-infra` (plataforma de todos los módulos de
    Ibaqué?), stack, estructura, comandos, variables, dominios centrales y
    subdominios de módulos, deploy dormido y referencia al mapa/specs.
  - `AGENTS.md`: arquitectura de plataforma, marca Ibaqué? / La Bitácora,
    reglas de git, comandos y límites (sin secretos, sin web corporativa).
  - Verificar que no se copió el README de CCD (se escribe de cero).
  - Depende de: T6, T7 · Archivos: 2.
  - Verificar: grep CCD en raíz = 0 (excluyendo lockfiles).

### Checkpoint B (Tasks 6-8)
- [x] `bash -n deploy/*.sh server/scripts/*.sh` sin errores.
- [x] `git grep` de marca CCD en código/config/docs = 0.
- [x] Revisión humana de la estructura y docs.

### Phase 3: Entorno local y validación

- [x] **Task 9: PostgreSQL 17 local y base de datos** (M)
  - Instalar PostgreSQL 17 en Windows (winget o instalador silencioso),
    crear usuario `ibaque`, BD `ibaque_infra`, y `server/.env` local
    (gitignored) con `DATABASE_URL` local.
  - Aplicar migraciones (`npm run db:migrate`) o verificar conexión.
  - Depende de: T3 · Archivos: entorno local + `server/.env` ignorado.
  - Verificar: `psql` conecta a `ibaque_infra`; tablas creadas; `.env` no
    aparece en `git status`.

- [x] **Task 10: Dependencias y gates de validación** (M)
  - `npm ci` en `server/` y `admin/` (actualizar lockfiles si hace falta).
  - Server: `npm run typecheck`, `npm run lint`, `npm run test`
    (PostgreSQL activo); Admin: `npm run validate` (`astro check` + `eslint` +
    build SSR).
  - Depende de: T9 · Archivos: lockfiles si cambian.
  - Verificar: comandos en verde; sin `.env` ni secretos en git.

### Checkpoint C (Final)
- [x] Criterios de éxito de `SPEC-infra-core.md` cumplidos.
- [x] Commit local atómico(s) en `main`; árbol limpio.
- [x] Resumen al humano; crear remoto/push solo tras su aprobación.

## Risks and Mitigations

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Instalar PostgreSQL en Windows requiere permisos/administrador o servicio | Medio | Probar winget primero; si falla, instalador ZIP portable o EDB; documentar bloqueo y no declarar tests en verde sin BD |
| `npm ci` falla por lockfiles con nombre viejo | Bajo | Actualizar lockfile con `npm install --package-lock-only` tras renombrar `package.json` |
| Referencias CCD escondidas en textos legales/correos | Medio | Barrido grep recursivo + revisión manual de páginas del panel |
| Copiar `.env`/`server/.env` con SMTP real y contraseña | Alto | Copia selectiva por lista; verificar `.gitignore` y `git status`; nunca ejecutar copia recursiva desde raíz de `ccd-infra` |
| Cambiar nombres técnicos rompe scripts o rutas | Medio | Cambios guiados por grep de `ccd`, `ibaque` y revisión de `bash -n`; probar API en local |
| `ccd-infra` original contaminado | Alto | Operar solo en `ibaque-infra`; comprobar `git -C ccd-infra status --short` al final |

## Open Questions

- Ninguna bloqueante: dominios centrales, nombres `ibaque_*` y PostgreSQL
  local aprobados; alcance de módulos aclarado. Remoto/push queda para después
  del checkpoint final.
