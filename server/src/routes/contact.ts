import type { FastifyPluginAsync } from "fastify";
import { db } from "../db/index.js";
import { contacts } from "../db/schema.js";
import { limiter } from "../lib/rate.js";
import {
  contactSchema,
  normalizeEmail,
  sendValidationError,
} from "../lib/validation.js";

export const contactRoutes: FastifyPluginAsync = async (app) => {
  app.post("/api/contact", { ...limiter(10) }, async (request, reply) => {
    const parsed = contactSchema.safeParse(request.body);
    if (!parsed.success) return sendValidationError(reply, parsed.error);

    const data = parsed.data;
    const rows = await db
      .insert(contacts)
      .values({
        nombre: data.nombre,
        email: normalizeEmail(data.email),
        telefono: data.telefono,
        mensaje: data.mensaje,
        origen: data.origen ?? "blog",
      })
      .returning({ id: contacts.id });

    return reply.status(201).send({ ok: true, id: rows[0]!.id });
  });
};
