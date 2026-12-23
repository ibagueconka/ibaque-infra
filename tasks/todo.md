# Todo — `infra-core` (plataforma `ibaque-infra`)

## Fase 1 — Base y rebranding de código

- [x] **Task 1: Copiar base limpia y `git init`**
  - Copiar `ccd-infra` → `ibaque-infra` excluyendo `.git`, `node_modules`,
    `dist`, `.astro`, `.env`, `server/.env`, `server/backups`, `docs/`,
    `server/scripts/seed-autores.ts`, `server/scripts/seed-autor-institucional.ts`.
  - Conservar `CAPABILITY-MAP.md`, `SPEC-infra-core.md`, `tasks/`.
  - `git init -b main`.
  - Verificar: `git status --short` sin `.env`, `node_modules`, `dist`,
    `.astro`, `backups`; `ccd-infra` intacto.
  - Depende de: — · Archivos: árbol copiado.

- [x] **Task 2: Server — identidad técnica y marca en código**
  - `server/package.json`: `@ibaque/server`, descripción propia, quitar
    `admin:seed-autores`.
  - `server/src/services/sessions.ts`: cookie `ibaque_session`.
  - `server/src/lib/emailTemplates.ts`: marca base «IbaQué?» (con La Bitácora
    donde el flujo sea del blog) y textos sin Corporación.
  - `server/tests/helpers.ts`: cookie `ibaque_session`, boundary
    `----bitacora-`.
  - Verificar: grep CCD en esos 4 archivos = 0.
  - Depende de: T1 · Archivos: 4.

- [x] **Task 3: Server — boletín, suscripción y plantilla .env**
  - `server/src/routes/subscribe.ts`: página de baja con marca La Bitácora /
    IbaQué? y enlace `https://bitacora.ibaque.org`.
  - `server/src/services/newsletter.ts`: cabecera/pie con marca propia; sin
    Instagram de CCD.
  - `server/.env.example`: `ibaque`/`ibaque_infra`, dominios
    `api.ibaque.org`, `panel.ibaque.org`,
    `bitacora.ibaque.org`, `SMTP_FROM` de La Bitácora.
  - Verificar: grep CCD en esos 3 archivos = 0.
  - Depende de: T2 · Archivos: 3.

- [x] **Task 4: Admin — cookie, layout y páginas de acceso**
  - `admin/package.json`: `@ibaque/admin`, descripción propia.
  - `admin/src/lib/api.ts`: `SESSION_COOKIE = "ibaque_session"`.
  - `admin/src/layouts/Admin.astro`, `pages/login.astro`,
    `pages/solicitar.astro`, `pages/verificar.astro`: «IbaQué? · Panel»,
    acceso de autores (La Bitácora como primer módulo).
  - Verificar: grep CCD en esos archivos = 0.
  - Depende de: T2 · Archivos: 6.

- [x] **Task 5: Admin — páginas legales, sistema y metadatos**
  - `admin/src/pages/manifiesto.astro`, `normas-de-uso.astro`,
    `sistema.astro`, `stats.astro`: marca La Bitácora / IbaQué? y URL del blog
    `https://bitacora.ibaque.org`.
  - `admin/Dockerfile`: comentario/imagen propia.
  - Actualizar `admin/package-lock.json` y `server/package-lock.json`.
  - Verificar: grep CCD en `admin/src`, `admin/package.json`,
    `server/package.json` = 0.
  - Depende de: T4 · Archivos: 6.

### Checkpoint A (Tasks 1-5)
- [x] Sin referencias CCD en `server/src` y `admin/src`.
- [x] `git status` sin secretos ni artefactos.
- [ ] Revisión humana antes de seguir.

## Fase 2 — Configuración, deploy y docs

- [x] **Task 6: Configuración raíz — Compose, Caddy, `.env.example`, workflow**
  - `docker-compose.yml`: `name: ibaque-infra`, BD/usuario
    `ibaque`/`ibaque_infra`; quitar `DOMINIO_WEB` y volumen
    `/var/www/ccd-site`.
  - `deploy/Caddyfile`: solo `DOMINIO_API` y `DOMINIO_PANEL`.
  - `.env.example`: dominios centrales, `ALLOWED_ORIGINS` (Bitácora hoy y
    comentario para módulos futuros), `PANEL_URL`, `BLOG_URL`, `API_URL`,
    `SMTP_FROM` propios; sin `DOMINIO_WEB`.
  - `.github/workflows/deploy.yml`: `/opt/ibaque-infra/deploy/deploy.sh`.
  - Verificar: grep CCD en esos 4 archivos = 0.
  - Depende de: — · Archivos: 4.

- [x] **Task 7: Scripts de deploy — provisión, despliegue, respaldo, guardián**
  - `deploy/provision.sh`: repo `ibagueconka/ibaque-infra`, `/opt/ibaque-infra`,
    usuario `ibaque`, logs/cron `ibaque`, backups `ibaque`, sin
    `/var/www/ccd-site`.
  - `deploy/deploy.sh`: rutas/mensajes propios.
  - `deploy/backup.sh`, `deploy/guardian.sh`: BD `ibaque_infra`, usuario
    `ibaque`, rutas propias, namespace OCI `ibaque_guardian`.
  - `server/scripts/backup.sh`, `server/scripts/restore-check.sh`:
    `ibaque_infra` / `ibaque`, dumps `ibaque_infra_*`.
  - Verificar: `bash -n` en cada script; grep CCD = 0.
  - Depende de: T6 · Archivos: 6.

- [x] **Task 8: Documentación propia**
  - `README.md`: qué es (plataforma de todos los módulos de Ibaqué?), stack,
    estructura, comandos, variables, dominios centrales, deploy dormido,
    referencia a mapa/specs.
  - `AGENTS.md`: arquitectura de plataforma, marca, reglas git, comandos, límites.
  - Verificar: grep CCD en raíz = 0 (excluyendo lockfiles).
  - Depende de: T6, T7 · Archivos: 2.

### Checkpoint B (Tasks 6-8)
- [x] `bash -n` sobre scripts sin errores.
- [x] Grep de marca CCD en código/config/docs = 0 (falsos positivos: «cultural» genérico y título de prueba).
- [x] Revisión humana de estructura y docs.

## Fase 3 — Entorno local y validación

- [x] **Task 9: PostgreSQL 17 local y base de datos**
  - Instalar PostgreSQL 17 en Windows; crear usuario `ibaque`, BD
    `ibaque_infra`.
  - Crear `server/.env` local (ignorado por git) con `DATABASE_URL` local.
  - Aplicar migraciones (`npm run db:migrate`).
  - Verificar: conexión a `ibaque_infra` y tablas creadas; `.env` fuera de
    `git status`.
  - Depende de: T3 · Archivos: entorno local + `server/.env`.

- [x] **Task 10: Dependencias y gates de validación**
  - `npm ci` en `server/` y `admin/`; actualizar lockfiles si hace falta.
  - `server`: `npm run typecheck`, `npm run lint`, `npm run test`.
  - `admin`: `npm run validate` (`astro check` + `eslint` + build).
  - Verificar: todo en verde; sin `.env` ni secretos versionados.
  - Depende de: T9 · Archivos: lockfiles si cambian.

### Checkpoint C (Final)
- [x] Criterios de `SPEC-infra-core.md` cumplidos.
- [x] Commit local en `main`; árbol limpio.
- [x] Resumen al humano; remoto/push solo tras aprobación.
