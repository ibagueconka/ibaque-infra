import { desc, isNull } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { db } from "../db/index.js";
import { guardianEvents, systemMetrics } from "../db/schema.js";
import {
  CUOTA_EGRESS_GB,
  UMBRALES,
  cuotaRespaldosMb,
} from "../services/guardian.js";
import { requireAdmin } from "../plugins/auth.js";

/** Considera obsoleta una lectura del guardián si tiene más de 2 horas. */
const LECTURA_OBSOLETA_MS = 2 * 60 * 60 * 1000;

/**
 * Estado del guardián de cuota para la página «Sistema» del panel: última
 * instantánea, eventos abiertos (avisos y advertencias al admin) e
 * historial reciente.
 */
export const sistemaRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireAdmin);

  app.get("/api/admin/sistema", async (_request, reply) => {
    const [ultima] = await db
      .select()
      .from(systemMetrics)
      .orderBy(desc(systemMetrics.tomadoEn))
      .limit(1);

    const abiertos = await db
      .select()
      .from(guardianEvents)
      .where(isNull(guardianEvents.resueltoEn))
      .orderBy(desc(guardianEvents.creadoEn));

    const historial = await db
      .select()
      .from(guardianEvents)
      .orderBy(desc(guardianEvents.creadoEn))
      .limit(20);

    const obsoleto = ultima
      ? Date.now() - ultima.tomadoEn.getTime() > LECTURA_OBSOLETA_MS
      : true;

    return reply.send({
      ultima: ultima ?? null,
      obsoleto,
      abiertos,
      historial,
      umbrales: UMBRALES,
      cuotas: {
        egressGb: CUOTA_EGRESS_GB,
        respaldosMb: cuotaRespaldosMb(),
      },
    });
  });
};
