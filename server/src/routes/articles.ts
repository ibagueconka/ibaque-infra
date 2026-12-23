import { and, asc, count, eq, type SQL, sql } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { db } from "../db/index.js";
import { articleStats, comments } from "../db/schema.js";
import { promedioEstrellas } from "../lib/metrics.js";
import { limiter } from "../lib/rate.js";
import {
  commentSchema,
  normalizeEmail,
  ratingSchema,
  sendValidationError,
  slugParamSchema,
} from "../lib/validation.js";
import { getModeracionComentarios } from "../services/settings.js";

type Campo = "visitas" | "lecturas" | "likes";

/** Incrementa (o crea) un contador del artículo de forma atómica. */
async function incrementar(slug: string, campo: Campo): Promise<void> {
  const inicial: Record<Campo, number> = { visitas: 0, lecturas: 0, likes: 0 };
  inicial[campo] = 1;
  const suma: Record<Campo, SQL> = {
    visitas: sql`${articleStats.visitas} + 1`,
    lecturas: sql`${articleStats.lecturas} + 1`,
    likes: sql`${articleStats.likes} + 1`,
  };
  // En conflicto solo se incrementa EL contador pedido (los demás no se tocan).
  const set: Partial<Record<Campo, SQL>> & { actualizadoEn: Date } = {
    actualizadoEn: new Date(),
  };
  set[campo] = suma[campo];

  await db
    .insert(articleStats)
    .values({ articleSlug: slug, ...inicial, actualizadoEn: new Date() })
    .onConflictDoUpdate({
      target: articleStats.articleSlug,
      set,
    });
}

/**
 * Suma una valoración (1–5) al artículo: la suma y el número de votos se
 * incrementan juntos en una sola operación atómica. No se guarda quién
 * votó: el promedio se recalcula al leer con promedioEstrellas().
 */
async function valorar(slug: string, rating: number): Promise<void> {
  await db
    .insert(articleStats)
    .values({
      articleSlug: slug,
      estrellasSuma: rating,
      estrellasVotos: 1,
      actualizadoEn: new Date(),
    })
    .onConflictDoUpdate({
      target: articleStats.articleSlug,
      set: {
        estrellasSuma: sql`${articleStats.estrellasSuma} + ${rating}`,
        estrellasVotos: sql`${articleStats.estrellasVotos} + 1`,
        actualizadoEn: new Date(),
      },
    });
}

export const articleRoutes: FastifyPluginAsync = async (app) => {
  // --- Métricas -----------------------------------------------------------

  app.get("/api/articles/:slug/stats", async (request, reply) => {
    const params = slugParamSchema.safeParse(request.params);
    if (!params.success) return sendValidationError(reply, params.error);

    const slug = params.data.slug;
    const [stats] = await db
      .select()
      .from(articleStats)
      .where(eq(articleStats.articleSlug, slug));
    const [total] = await db
      .select({ total: count() })
      .from(comments)
      .where(
        and(
          eq(comments.articleSlug, slug),
          eq(comments.estado, "aprobado"),
        ),
      );

    return reply.send({
      visitas: stats?.visitas ?? 0,
      lecturas: stats?.lecturas ?? 0,
      likes: stats?.likes ?? 0,
      comentarios: total?.total ?? 0,
      valoracion: promedioEstrellas(
        stats?.estrellasSuma ?? 0,
        stats?.estrellasVotos ?? 0,
      ),
      votos: stats?.estrellasVotos ?? 0,
    });
  });

  app.post("/api/articles/:slug/view", async (request, reply) => {
    const params = slugParamSchema.safeParse(request.params);
    if (!params.success) return sendValidationError(reply, params.error);

    await incrementar(params.data.slug, "visitas");
    return reply.status(201).send({ ok: true });
  });

  app.post("/api/articles/:slug/read", async (request, reply) => {
    const params = slugParamSchema.safeParse(request.params);
    if (!params.success) return sendValidationError(reply, params.error);

    await incrementar(params.data.slug, "lecturas");
    return reply.status(201).send({ ok: true });
  });

  app.post(
    "/api/articles/:slug/like",
    { ...limiter(10) },
    async (request, reply) => {
      const params = slugParamSchema.safeParse(request.params);
      if (!params.success) return sendValidationError(reply, params.error);

      await incrementar(params.data.slug, "likes");
      const [stats] = await db
        .select({ likes: articleStats.likes })
        .from(articleStats)
        .where(eq(articleStats.articleSlug, params.data.slug));

      return reply
        .status(201)
        .send({ ok: true, likes: stats?.likes ?? 0 });
    },
  );

  app.post(
    "/api/articles/:slug/rate",
    { ...limiter(10) },
    async (request, reply) => {
      const params = slugParamSchema.safeParse(request.params);
      if (!params.success) return sendValidationError(reply, params.error);

      const parsed = ratingSchema.safeParse(request.body);
      if (!parsed.success) return sendValidationError(reply, parsed.error);

      await valorar(params.data.slug, parsed.data.rating);
      const [stats] = await db
        .select({
          suma: articleStats.estrellasSuma,
          votos: articleStats.estrellasVotos,
        })
        .from(articleStats)
        .where(eq(articleStats.articleSlug, params.data.slug));

      return reply.status(201).send({
        ok: true,
        valoracion: promedioEstrellas(stats?.suma ?? 0, stats?.votos ?? 0),
        votos: stats?.votos ?? 0,
      });
    },
  );

  // --- Comentarios --------------------------------------------------------

  app.get("/api/articles/:slug/comments", async (request, reply) => {
    const params = slugParamSchema.safeParse(request.params);
    if (!params.success) return sendValidationError(reply, params.error);

    const donde = and(
      eq(comments.articleSlug, params.data.slug),
      eq(comments.estado, "aprobado"),
    );
    const [total] = await db
      .select({ total: count() })
      .from(comments)
      .where(donde);
    // El correo NUNCA sale en la API pública.
    const items = await db
      .select({
        id: comments.id,
        nombre: comments.nombre,
        mensaje: comments.mensaje,
        creadoEn: comments.creadoEn,
      })
      .from(comments)
      .where(donde)
      .orderBy(asc(comments.creadoEn))
      .limit(200);

    return reply.send({ total: total?.total ?? 0, items });
  });

  app.post(
    "/api/articles/:slug/comments",
    { ...limiter(5) },
    async (request, reply) => {
      const params = slugParamSchema.safeParse(request.params);
      if (!params.success) return sendValidationError(reply, params.error);

      const body = (request.body ?? {}) as Record<string, unknown>;
      // Cebo anti-bots: si el campo oculto viene relleno, éxito simulado
      // sin persistir nada.
      if (typeof body.website === "string" && body.website.trim() !== "") {
        return reply.send({ ok: true });
      }

      const parsed = commentSchema.safeParse(request.body);
      if (!parsed.success) return sendValidationError(reply, parsed.error);

      const moderacion = await getModeracionComentarios();
      const estado = moderacion === "directa" ? "aprobado" : "pendiente";

      const rows = await db
        .insert(comments)
        .values({
          articleSlug: params.data.slug,
          nombre: parsed.data.nombre,
          email: normalizeEmail(parsed.data.email),
          mensaje: parsed.data.mensaje,
          estado,
        })
        .returning({ id: comments.id });

      return reply
        .status(201)
        .send({ ok: true, id: rows[0]!.id, estado });
    },
  );
};
