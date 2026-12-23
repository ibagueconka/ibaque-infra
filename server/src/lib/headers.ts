import type { FastifyInstance } from "fastify";

/**
 * Cabeceras de seguridad (Fase 4) en todas las respuestas de la API.
 *
 * HSTS solo lo aplica el navegador tras TLS (Caddy, Fase 5); enviarla aquí no
 * hace daño y sirve de defensa en profundidad si la API se expone directa.
 * Cualquier ruta puede sobrescribir una cabecera (última escritura gana).
 */
export const SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "content-security-policy":
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "cache-control": "no-store",
};

export function registerSecurityHeaders(app: FastifyInstance) {
  app.addHook("onRequest", async (_request, reply) => {
    for (const [clave, valor] of Object.entries(SECURITY_HEADERS)) {
      reply.header(clave, valor);
    }
  });
}
