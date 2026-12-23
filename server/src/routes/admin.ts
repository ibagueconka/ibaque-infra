import { and, count, desc, eq } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { db } from "../db/index.js";
import {
  admins,
  articleStats,
  auditLog,
  comments,
  contacts,
  subscribers,
} from "../db/schema.js";
import { toCsv } from "../lib/csv.js";
import { isUniqueViolation } from "../lib/errors.js";
import { promedioEstrellas } from "../lib/metrics.js";
import {
  comentarioEstadoSchema,
  comentarioQuerySchema,
  createSubscriberSchema,
  idParamSchema,
  leidoSchema,
  moderacionSchema,
  normalizeEmail,
  paginationSchema,
  sendValidationError,
  subscriberEstadoSchema,
} from "../lib/validation.js";
import { requireAdmin } from "../plugins/auth.js";
import { writeAudit } from "../services/audit.js";
import {
  getModeracionComentarios,
  setModeracionComentarios,
} from "../services/settings.js";

export const adminRoutes: FastifyPluginAsync = async (app) => {
  // Todas las rutas de este plugin exigen sesión de administrador con rol admin.
  app.addHook("preHandler", requireAdmin);

  // --- Suscriptores -------------------------------------------------------

  // Alta manual (desde el panel).
  app.post("/api/admin/subscribers", async (request, reply) => {
    const body = createSubscriberSchema.safeParse(request.body);
    if (!body.success) return sendValidationError(reply, body.error);

    try {
      const rows = await db
        .insert(subscribers)
        .values({ email: normalizeEmail(body.data.email) })
        .returning();
      await writeAudit(request.admin?.id ?? null, "subscriber_alta", {
        id: rows[0]!.id,
      });
      return reply.status(201).send({ ok: true, subscriber: rows[0] });
    } catch (err) {
      if (isUniqueViolation(err)) {
        return reply.status(409).send({ error: "email_duplicado" });
      }
      throw err;
    }
  });

  app.get("/api/admin/subscribers", async (request, reply) => {
    const parsed = paginationSchema.safeParse(request.query);
    if (!parsed.success) return sendValidationError(reply, parsed.error);

    const { limit, offset } = parsed.data;
    const totalRows = await db.select({ total: count() }).from(subscribers);
    const items = await db
      .select()
      .from(subscribers)
      .orderBy(desc(subscribers.creadoEn))
      .limit(limit)
      .offset(offset);

    return reply.send({ total: totalRows[0]?.total ?? 0, items });
  });

  // Exportación CSV de todos los suscriptores.
  app.get("/api/admin/subscribers/export", async (_request, reply) => {
    const rows = await db
      .select()
      .from(subscribers)
      .orderBy(subscribers.creadoEn);

    const csv = toCsv(
      ["email", "estado", "creado_en"],
      rows.map((s) => [s.email, s.estado, s.creadoEn.toISOString()]),
    );
    const fecha = new Date().toISOString().slice(0, 10);

    return reply
      .header("content-type", "text/csv; charset=utf-8")
      .header(
        "content-disposition",
        `attachment; filename="suscriptores-${fecha}.csv"`,
      )
      .send(csv);
  });

  app.patch("/api/admin/subscribers/:id", async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) return sendValidationError(reply, params.error);
    const body = subscriberEstadoSchema.safeParse(request.body);
    if (!body.success) return sendValidationError(reply, body.error);

    const updated = await db
      .update(subscribers)
      .set({ estado: body.data.estado })
      .where(eq(subscribers.id, params.data.id))
      .returning({ id: subscribers.id });
    if (updated.length === 0) {
      return reply.status(404).send({ error: "no_encontrado" });
    }

    await writeAudit(request.admin?.id ?? null, "subscriber_estado", {
      id: params.data.id,
      estado: body.data.estado,
    });
    return reply.send({ ok: true });
  });

  app.delete("/api/admin/subscribers/:id", async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) return sendValidationError(reply, params.error);

    const deleted = await db
      .delete(subscribers)
      .where(eq(subscribers.id, params.data.id))
      .returning({ id: subscribers.id });
    if (deleted.length === 0) {
      return reply.status(404).send({ error: "no_encontrado" });
    }

    await writeAudit(request.admin?.id ?? null, "subscriber_eliminado", {
      id: params.data.id,
    });
    return reply.send({ ok: true });
  });

  // --- Contactos ----------------------------------------------------------

  app.get("/api/admin/contacts", async (request, reply) => {
    const parsed = paginationSchema.safeParse(request.query);
    if (!parsed.success) return sendValidationError(reply, parsed.error);

    const { limit, offset } = parsed.data;
    const totalRows = await db.select({ total: count() }).from(contacts);
    const items = await db
      .select()
      .from(contacts)
      .orderBy(desc(contacts.creadoEn))
      .limit(limit)
      .offset(offset);

    return reply.send({ total: totalRows[0]?.total ?? 0, items });
  });

  // Marcar como leído / no leído (bandeja).
  app.patch("/api/admin/contacts/:id", async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) return sendValidationError(reply, params.error);
    const body = leidoSchema.safeParse(request.body);
    if (!body.success) return sendValidationError(reply, body.error);

    const updated = await db
      .update(contacts)
      .set({ leido: body.data.leido })
      .where(eq(contacts.id, params.data.id))
      .returning({ id: contacts.id });
    if (updated.length === 0) {
      return reply.status(404).send({ error: "no_encontrado" });
    }

    await writeAudit(request.admin?.id ?? null, "contacto_estado", {
      id: params.data.id,
      leido: body.data.leido,
    });
    return reply.send({ ok: true });
  });

  app.delete("/api/admin/contacts/:id", async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) return sendValidationError(reply, params.error);

    const deleted = await db
      .delete(contacts)
      .where(eq(contacts.id, params.data.id))
      .returning({ id: contacts.id });
    if (deleted.length === 0) {
      return reply.status(404).send({ error: "no_encontrado" });
    }

    await writeAudit(request.admin?.id ?? null, "contacto_eliminado", {
      id: params.data.id,
    });
    return reply.send({ ok: true });
  });

  // --- Trazabilidad -------------------------------------------------------

  app.get("/api/admin/audit-log", async (_request, reply) => {
    const items = await db
      .select({
        id: auditLog.id,
        adminId: auditLog.adminId,
        adminEmail: admins.email,
        accion: auditLog.accion,
        detalle: auditLog.detalle,
        creadoEn: auditLog.creadoEn,
      })
      .from(auditLog)
      .leftJoin(admins, eq(auditLog.adminId, admins.id))
      .orderBy(desc(auditLog.creadoEn))
      .limit(100);

    return reply.send({ items });
  });

  // --- Comentarios del blog (Fase 4.5) ------------------------------------

  app.get("/api/admin/comments", async (request, reply) => {
    const parsed = comentarioQuerySchema.safeParse(request.query);
    if (!parsed.success) return sendValidationError(reply, parsed.error);

    const where = and(
      parsed.data.estado
        ? eq(comments.estado, parsed.data.estado)
        : undefined,
      parsed.data.slug
        ? eq(comments.articleSlug, parsed.data.slug)
        : undefined,
    );

    const totalRows = await db
      .select({ total: count() })
      .from(comments)
      .where(where);
    const items = await db
      .select()
      .from(comments)
      .where(where)
      .orderBy(desc(comments.creadoEn))
      .limit(parsed.data.limit)
      .offset(parsed.data.offset);

    return reply.send({ total: totalRows[0]?.total ?? 0, items });
  });

  app.patch("/api/admin/comments/:id", async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) return sendValidationError(reply, params.error);
    const body = comentarioEstadoSchema.safeParse(request.body);
    if (!body.success) return sendValidationError(reply, body.error);

    const updated = await db
      .update(comments)
      .set({ estado: body.data.estado })
      .where(eq(comments.id, params.data.id))
      .returning({ id: comments.id });
    if (updated.length === 0) {
      return reply.status(404).send({ error: "no_encontrado" });
    }

    await writeAudit(request.admin?.id ?? null, "comentario_estado", {
      id: params.data.id,
      estado: body.data.estado,
    });
    return reply.send({ ok: true });
  });

  app.delete("/api/admin/comments/:id", async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) return sendValidationError(reply, params.error);

    const deleted = await db
      .delete(comments)
      .where(eq(comments.id, params.data.id))
      .returning({ id: comments.id });
    if (deleted.length === 0) {
      return reply.status(404).send({ error: "no_encontrado" });
    }

    await writeAudit(request.admin?.id ?? null, "comentario_eliminado", {
      id: params.data.id,
    });
    return reply.send({ ok: true });
  });

  // --- Métricas de artículos (Fase 4.5) -----------------------------------

  app.get("/api/admin/articles-stats", async (_request, reply) => {
    const stats = await db
      .select()
      .from(articleStats)
      .orderBy(desc(articleStats.visitas));
    const conteos = await db
      .select({ slug: comments.articleSlug, total: count() })
      .from(comments)
      .where(eq(comments.estado, "aprobado"))
      .groupBy(comments.articleSlug);
    const comentariosPorSlug = new Map(conteos.map((c) => [c.slug, c.total]));

    // Une métricas y comentarios: un artículo puede existir en solo uno
    // de los dos lados (p. ej. con comentarios pero sin visitas aún).
    const slugs = new Set([
      ...stats.map((s) => s.articleSlug),
      ...conteos.map((c) => c.slug),
    ]);
    const items = [...slugs].map((slug) => {
      const fila = stats.find((s) => s.articleSlug === slug);
      return {
        articleSlug: slug,
        visitas: fila?.visitas ?? 0,
        lecturas: fila?.lecturas ?? 0,
        likes: fila?.likes ?? 0,
        valoracion: promedioEstrellas(
          fila?.estrellasSuma ?? 0,
          fila?.estrellasVotos ?? 0,
        ),
        votos: fila?.estrellasVotos ?? 0,
        actualizadoEn: fila?.actualizadoEn ?? null,
        comentarios: comentariosPorSlug.get(slug) ?? 0,
      };
    });
    items.sort((a, b) => b.visitas - a.visitas);

    return reply.send({ items });
  });

  // --- Ajustes de comentarios (conmutador de moderación) ------------------

  app.get("/api/admin/settings/comments", async (_request, reply) => {
    return reply.send({ moderacion: await getModeracionComentarios() });
  });

  app.put("/api/admin/settings/comments", async (request, reply) => {
    const body = moderacionSchema.safeParse(request.body);
    if (!body.success) return sendValidationError(reply, body.error);

    await setModeracionComentarios(body.data.moderacion);
    await writeAudit(request.admin?.id ?? null, "ajuste_moderacion", {
      moderacion: body.data.moderacion,
    });
    return reply.send({ ok: true, moderacion: body.data.moderacion });
  });
};
