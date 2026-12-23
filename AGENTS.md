# AGENTS.md — `ibaque-infra`

Guía para agentes que trabajen en este repositorio (plataforma **IbaQué?**).

## Arquitectura de plataforma

- **Una API y un panel centrales** dan soporte a todos los módulos/subdominios de IbaQué?. **La Bitácora** (`https://bitacora.ibaque.org`) es el primer cliente.
- Un módulo nuevo consume la API con `PUBLIC_API_URL` y enlaza el panel con `PUBLIC_PANEL_URL`; su origen se añade a `ALLOWED_ORIGINS` y, si publica web, su bloque de subdominio se añade a `deploy/Caddyfile`. Sin multi-tenant en esta fase.
- **Cada módulo conserva su dominio y su alcance:** las cuentas de autor, normas/manifiesto y panel editorial son del blog; los lectores solo se suscriben al boletín. La suscripción/boletín puede reutilizarse para notificaciones y boletines de programación cultural en módulos futuros.
- Las tablas y rutas de cada módulo se añaden al esquema compartido (`server/src/db/schema.ts`, migraciones Drizzle, rutas `/api/...`) sin duplicar despliegue, correo ni respaldos.

## Marca y textos

- Marca paraguas: **IbaQué?** (Q mayúscula); el blog: **La Bitácora**.
- Voz discreta. Usar **«Crónicas Provinciales»**, nunca «provincianas».
- Sin referencias a Cultura y Desarrollo / CCD (copia base superada); mantener el rebranding limpio.
- No incluir la web corporativa ni `DOMINIO_WEB`.

## Nombres técnicos

- Paquetes: `@ibaque/server`, `@ibaque/admin`; Compose `ibaque-infra`.
- PostgreSQL: usuario `ibaque`, base `ibaque_infra`.
- Ruta del servidor: `/opt/ibaque-infra`; usuario de sistema, logs y cron con prefijo `ibaque`; backups `/var/backups/ibaque`; estado `/var/lib/ibaque`; cookie `ibaque_session`; namespace OCI `ibaque_guardian`.

## Comandos

En Windows usar `cmd /c npm …` (no `npm.ps1`).

- `server/`: `npm ci`, `npm run db:migrate`, `npm run dev`, `npm run typecheck`, `npm run lint`, `npm run test`, `npm run validate`.
- `admin/`: `npm ci`, `npm run dev`, `npm run validate` (`astro check` + `eslint` + build SSR).
- Tests del server requieren PostgreSQL local (`DATABASE_URL` en `server/.env`, usuario `ibaque`, base `ibaque_infra`).
- Scripts de deploy: validar sintaxis con `bash -n deploy/*.sh server/scripts/*.sh`.

## Reglas de trabajo

- No versionar `.env`, `server/.env`, `node_modules`, `dist`, `.astro` ni `server/backups`.
- No ejecutar despliegues, cambios de DNS/servidor, ni activar `DEPLOY_ENABLED` sin aprobación explícita.
- No tocar repos ajenos a `ibaque-infra` (p. ej. `ccd-infra` o repos de `culturaydesarrollo`) sin pedirlo.
- Cambios de dependencias: usar `npm install --package-lock-only` para lockfiles o `npm ci`; no ejecutar `npm audit fix` (y menos `--force`) sin aprobación.
- Documentación de referencia: `CAPABILITY-MAP.md`, `SPEC-infra-core.md`, `tasks/plan.md`, `tasks/todo.md` y `README.md`.
