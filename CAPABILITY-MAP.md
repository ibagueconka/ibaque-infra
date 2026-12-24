# Capability Map — IbaQué? · Plataforma `ibaque-infra` y módulos

Iniciativa: llevar a `ibagueconka` la infraestructura transversal que aloja y
da soporte a **todos los módulos y subdominios de IbaQué?** (La Bitácora como
primer cliente), junto con las utilidades y los proyectos creados para Cultura
y Desarrollo, adaptados a la marca **IbaQué?**.

## Decisiones aprobadas (2026-12-23)

- Infraestructura adaptada en repo nuevo **`ibagueconka/ibaque-infra`**
  (separado de `bitacora` e `IbaQue`), con nombres técnicos genéricos
  `ibaque_*` para servir a todo el ecosistema, no solo al blog.
- Arquitectura de plataforma: **una API y un panel centrales** para todos los
  módulos. La Bitácora (`bitacora.ibaque.org`) es el primer cliente; los
  futuros subdominios consumen la misma API y se habilitan en
  `ALLOWED_ORIGINS`. Caddy añade los bloques de cada módulo cuando exista.
- Dominios confirmados: API en `api.ibaque.org`, panel en `panel.ibaque.org`;
  primer módulo publicado en `https://bitacora.ibaque.org`.
- Cuentas solo para **autores del blog** (registro, verificación de correo,
  aprobación y panel editorial); no se plantean cuentas para otros módulos.
  Los lectores solo se suscriben al boletín.
- Alcance de módulos: autoría, normas/manifiesto y administración editorial
  son propios de La Bitácora. La suscripción/boletín nace para el blog y queda
  como base reutilizable para **notificaciones y boletines de programación
  cultural** en módulos futuros.
- Deploy: **código listo** (Docker Compose + Caddy + scripts + workflow dormido);
  sin desplegar en servidor ni tocar DNS ahora.
- **Web corporativa (`ccd`) fuera de alcance.**
- `opencode-skills`: debe servir para **cualquier uso de OpenCode** (no solo CCD).
- `xr-projects`: proyectos AR/XR con **marca IbaQué?** bajo `ibagueconka`.
- No se copian `.env` ni secretos reales de CCD; no se toca nada de `culturaydesarrollo`.

## Mapa de módulos

| Module id | Responsibility | Depends on |
|---|---|---|
| `infra-core` | Copiar `ccd-infra` a `ibagueconka/ibaque-infra` como plataforma base de todo Ibaqué?: paquetes, BD, rutas, dominios centrales, plantillas `.env`, Docker/Caddy solo API+panel, limpieza de marca CCD, README/AGENTS propios y validación local, extensible a nuevos módulos/subdominios | — |
| `identity` | Flujo de autoría del blog: **landing pública del panel** (`panel.ibaque.org/`, hoy redirige a `/login`) como puerta de entrada, registro, verificación de correo, normas y manifiesto propios de La Bitácora, aprobación y login/sesiones del panel editorial; textos de correos. No son cuentas genéricas para otros módulos | `infra-core` |
| `digest` | Boletín de La Bitácora: suscripción, baja, confirmación (double opt-in), preferencias y envío automático de artículos nuevos; base reutilizable para notificaciones y boletines de programación cultural. **Acceso desde la landing pública del panel** (enlace desde La Bitácora) | `infra-core` |
| `deploy-vps` | Dejar listo Oracle Always Free/VPS: provisión, despliegue, respaldos, guardián, runbook propio y workflow dormido (sin desplegar) | `infra-core` |
| `blog-integration` | Activar en `bitacora` los widgets existentes con `PUBLIC_API_URL` / `PUBLIC_PANEL_URL`, textos legales y plantillas propias; verificación local | `identity`, `digest`, `deploy-vps` |
| `local-tools` | Copiar y rebautizar Taller Go y taller-posts de `ccd_blog-fase45/local-tools` para La Bitácora | — |
| `content-utils` | Recuperar/adaptar `blog_utils` (manual y generador MDX); si no aparece en respaldos, documentar la ausencia | — |
| `agent-setup` | `opencode-skills` generalizado para cualquier uso de OpenCode bajo `ibagueconka`; guía/plantilla de MCPs sin tokens; `opencode.json` de proyecto | — |
| `xr-projects` | Inventariar y adaptar con marca IbaQué? los proyectos AR/XR de `xr-su` (`marcador-ar`, `marcador-basquetbol`, `exposicion-ccd`, `mcp-spheroid`, corpus Spheroid y skills XR) | — |

## Orden de construcción

`infra-core` → `identity` → `digest` → `deploy-vps` → `blog-integration`

En paralelo cuando se abran sus specs: `local-tools`, `content-utils`,
`agent-setup`, `xr-projects`.

## Modelo de plataforma

- **Núcleo compartido:** `ibaque-infra` concentra API, panel, PostgreSQL,
  sesiones, correo, respaldos y operación para todo IbaQué?.
- **Módulos como clientes:** cada módulo o subdominio (La Bitácora, futuros
  proyectos) consume la API central con sus propias credenciales públicas y se
  registra en CORS; el panel central administra el conjunto.
- **Cada módulo conserva su dominio:** la infraestructura es compartida, pero
  no se fuerza un modelo único. La autoría y el panel editorial son del blog;
  la suscripción/boletín puede reutilizarse para notificaciones y boletines de
  programación cultural.
- **Esquema compartido por módulo:** las tablas y rutas existentes del blog se
  conservan en `infra-core`; los módulos nuevos añaden sus propias tablas y
  rutas `/api/...` sin duplicar despliegue, correo ni respaldos.
- **Sin multi-tenant todavía:** no hay aislamiento por organización ni
  subdominios dinámicos; se añadirán cuando un módulo lo exija.

## Fuera de alcance

- Repo `ccd` (web corporativa).
- Cambios en repos de `culturaydesarrollo`.
- Despliegue real en VPS, DNS y compra/alta de servidor (solo código listo).
- Cuentas de lector (solo suscripción al boletín).

## Índice de specs

- `SPEC-infra-core.md` — pendiente de aprobación.
- Resto de módulos: se redactan en orden de dependencia tras aprobar el anterior.
