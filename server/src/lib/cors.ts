import type { FastifyInstance } from "fastify";

/**
 * CORS mínimo para la integración blog↔API (Fase 3).
 *
 * Solo se aceptan los orígenes listados en la variable ALLOWED_ORIGINS
 * (separados por coma); sin esa variable se usan los orígenes locales de
 * desarrollo. Los endpoints públicos no envían cookies, así que no se
 * autoriza `credentials`. El registro se hace ANTES del rate limit para que
 * las respuestas de error (4xx/5xx) también lleven las cabeceras y el
 * navegador pueda leerlas desde el blog.
 */
export const ORIGENES_LOCALES = [
  "http://localhost:4321",
  "http://127.0.0.1:4321",
];

export function allowedOrigins(): string[] {
  const raw = process.env.ALLOWED_ORIGINS;
  if (!raw) return ORIGENES_LOCALES;
  return raw
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function registerCors(app: FastifyInstance) {
  const permitidos = new Set(allowedOrigins());

  if (process.env.NODE_ENV === "production" && !process.env.ALLOWED_ORIGINS) {
    app.log.warn(
      "ALLOWED_ORIGINS no está definida: CORS se limitará a los orígenes locales del blog",
    );
  }

  app.addHook("onRequest", async (request, reply) => {
    const origin = request.headers.origin;
    const permitido = origin !== undefined && permitidos.has(origin);

    if (permitido) {
      reply.header("access-control-allow-origin", origin);
      reply.header("vary", "Origin");
    }

    if (request.method === "OPTIONS") {
      if (permitido) {
        reply.header("access-control-allow-methods", "GET, POST, OPTIONS");
        reply.header("access-control-allow-headers", "Content-Type, Accept");
        reply.header("access-control-max-age", "86400");
      }
      return reply.status(204).send();
    }
  });
}
