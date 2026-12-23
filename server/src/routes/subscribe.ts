import type { FastifyPluginAsync } from "fastify";
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { subscribers } from "../db/schema.js";
import { isUniqueViolation } from "../lib/errors.js";
import { limiter } from "../lib/rate.js";
import {
  normalizeEmail,
  sendValidationError,
  subscribeSchema,
} from "../lib/validation.js";

/**
 * Página HTML mínima que ve quien pulsa el enlace del correo: los clientes
 * de correo no siguen enlaces JSON, así que la baja responde HTML.
 */
function pagina(titulo: string, parrafo: string): string {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titulo} · La Bitácora</title>
</head>
<body style="margin:0;background:#f4f1ee;font-family:Georgia,'Times New Roman',serif;color:#24130f;display:flex;min-height:100vh;align-items:center;justify-content:center;">
  <div style="max-width:520px;margin:0 auto;padding:32px 24px;text-align:center;">
    <p style="font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#7a6a60;margin:0 0 16px;">La Bitácora · IbaQué?</p>
    <h1 style="font-size:24px;font-weight:normal;margin:0 0 12px;">${titulo}</h1>
    <p style="font-size:15px;line-height:1.6;margin:0 0 24px;">${parrafo}</p>
    <p style="font-size:13px;margin:0;"><a href="https://bitacora.ibaque.org/" style="color:#7a6a60;">bitacora.ibaque.org</a></p>
  </div>
</body>
</html>`;
}

export const subscribeRoutes: FastifyPluginAsync = async (app) => {
  app.post("/api/subscribe", { ...limiter(5) }, async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;

    // Cebo anti-bots: si el campo oculto viene relleno, éxito simulado
    // sin persistir nada.
    if (typeof body.website === "string" && body.website.trim() !== "") {
      return reply.send({ ok: true });
    }

    const parsed = subscribeSchema.safeParse(request.body);
    if (!parsed.success) return sendValidationError(reply, parsed.error);

    try {
      const rows = await db
        .insert(subscribers)
        .values({ email: normalizeEmail(parsed.data.email) })
        .returning({ id: subscribers.id });
      return reply.status(201).send({ ok: true, id: rows[0]!.id });
    } catch (err) {
      if (isUniqueViolation(err)) {
        // Idempotente: ya estaba suscrito (no filtra información).
        return reply.send({ ok: true, duplicado: true });
      }
      throw err;
    }
  });

  /**
   * Enlace «Darte de baja» del boletín (Fase 4.9): llega como GET desde el
   * pie de un correo, valida el token (32 hex, unívoco por suscriptor),
   * marca `baja` —idempotente, el siguiente envío ya no lo incluye— y
   * responde una página; token ausente, mal formado o desconocido → 404.
   */
  app.get("/api/subscribe/baja", { ...limiter(10) }, async (request, reply) => {
    const { token } = request.query as { token?: unknown };
    if (typeof token === "string" && /^[0-9a-f]{32}$/.test(token)) {
      const filas = await db
        .update(subscribers)
        .set({ estado: "baja" })
        .where(eq(subscribers.tokenBaja, token))
        .returning({ id: subscribers.id });
      if (filas.length > 0) {
        return reply.type("text/html; charset=utf-8").send(
          pagina(
            "Baja confirmada",
            "Ya no recibirás el boletín de novedades del blog. Si cambiaste de opinión, puedes volver a suscribirte desde el formulario de la portada.",
          ),
        );
      }
    }
    return reply.status(404).type("text/html; charset=utf-8").send(
      pagina(
        "Enlace no válido",
        "El enlace de baja no es válido o ya no está activo. Para darte de baja, usa el enlace del pie de cualquier correo del boletín.",
      ),
    );
  });
};
