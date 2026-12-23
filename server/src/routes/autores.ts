import { and, desc, eq } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { db } from "../db/index.js";
import { admins, emails, sessions } from "../db/schema.js";
import type { Admin } from "../db/schema.js";
import {
  ASUNTO_APROBADA,
  ASUNTO_RECHAZADA,
  ASUNTO_VERIFICACION,
  plantillaCuentaAprobada,
  plantillaCuentaRechazada,
  plantillaVerificacion,
} from "../lib/emailTemplates.js";
import { isUniqueViolation } from "../lib/errors.js";
import { comprobarFoto } from "../lib/foto.js";
import { leerFormulario } from "../lib/multipart.js";
import { perfilCompleto, validarBio } from "../lib/perfil.js";
import {
  autoresCrearSchema,
  autoresQuerySchema,
  emailsQuerySchema,
  estadoSchema,
  idParamSchema,
  normalizeEmail,
  resetSchema,
  sendValidationError,
} from "../lib/validation.js";
import { requireAdmin } from "../plugins/auth.js";
import {
  createAdmin,
  emailEnUso,
  hashPassword,
  usernameEnUso,
} from "../services/admins.js";
import { writeAudit } from "../services/audit.js";
import { crearTokenEmail } from "../services/emailTokens.js";
import { enviarCorreo } from "../services/mailer.js";

/**
 * Fila pública de una cuenta: todo menos el hash de la contraseña y los
 * bytes de la foto (que salen por su endpoint dedicado).
 */
function datosAutor(autor: Admin) {
  const { passwordHash: _passwordHash, foto: _foto, ...datos } = autor;
  return { ...datos, tieneFoto: autor.foto !== null };
}

/** Cuenta con rol «autor» por id, o null. */
async function obtenerAutor(id: number): Promise<Admin | null> {
  const rows = await db
    .select()
    .from(admins)
    .where(and(eq(admins.id, id), eq(admins.rol, "autor")))
    .limit(1);
  return rows[0] ?? null;
}

export const autoresRoutes: FastifyPluginAsync = async (app) => {
  // Todas las rutas de este plugin exigen sesión con rol «admin».
  app.addHook("preHandler", requireAdmin);

  // --- Listado y alta -----------------------------------------------------

  app.get("/api/admin/autores", async (request, reply) => {
    const parsed = autoresQuerySchema.safeParse(request.query);
    if (!parsed.success) return sendValidationError(reply, parsed.error);

    const filas = await db
      .select()
      .from(admins)
      .where(
        and(
          eq(admins.rol, "autor"),
          parsed.data.estado ? eq(admins.estado, parsed.data.estado) : undefined,
        ),
      )
      .orderBy(desc(admins.creadoEn));

    return reply.send({ autores: filas.map(datosAutor) });
  });

  app.get("/api/admin/autores/:id/foto", async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) return sendValidationError(reply, params.error);

    const autor = await obtenerAutor(params.data.id);
    if (!autor) return reply.status(404).send({ error: "no_encontrado" });
    if (!autor.foto) return reply.status(404).send({ error: "foto_ausente" });
    return reply
      .header("content-type", autor.fotoMime ?? "application/octet-stream")
      .send(autor.foto);
  });

  app.post("/api/admin/autores", async (request, reply) => {
    // Alta en multipart: el panel envía bio y fotografía con las credenciales.
    const { campos, foto } = await leerFormulario(request);

    const bio = validarBio(campos.bio);
    if (!bio.ok) return reply.status(400).send({ error: bio.error });

    const parsed = autoresCrearSchema.safeParse({
      nombre: campos.nombre,
      email: campos.email,
      username: campos.username,
      password: campos.password,
    });
    if (!parsed.success) return sendValidationError(reply, parsed.error);

    if (!foto) return reply.status(400).send({ error: "foto_requerida" });
    const resultadoFoto = comprobarFoto(foto.datos);
    if (!resultadoFoto.ok) {
      return reply.status(400).send({ error: resultadoFoto.error });
    }

    const email = normalizeEmail(parsed.data.email);
    const username = parsed.data.username;

    if (await usernameEnUso(username)) {
      return reply.status(409).send({ error: "username_en_uso" });
    }
    if (await emailEnUso(email)) {
      return reply.status(409).send({ error: "email_en_uso" });
    }

    try {
      const autor = await createAdmin(
        email,
        parsed.data.nombre,
        parsed.data.password,
        {
          username,
          rol: "autor",
          // Nace pendiente: para estar activo hace falta el perfil completo
          // (correo verificado, bio, foto, normas y manifiesto), y las
          // aceptaciones solo puede darlas el propio autor al entrar.
          estado: "pendiente",
          emailVerificado: false,
          credencialesProvisionales: false,
          bio: bio.bio,
          foto: resultadoFoto.foto.datos,
          fotoMime: resultadoFoto.foto.mime,
        },
      );

      const token = await crearTokenEmail(autor.id, "verificacion");
      await enviarCorreo({
        destinatario: email,
        asunto: ASUNTO_VERIFICACION,
        cuerpoHtml: plantillaVerificacion(token),
      });
      await writeAudit(request.admin?.id ?? null, "autor_creado", {
        id: autor.id,
        email,
      });
      return reply.status(201).send({ ok: true, autor: datosAutor(autor) });
    } catch (err) {
      // Carrera entre la comprobación y el alta: el mismo 409 según la clave.
      if (isUniqueViolation(err)) {
        const motivo = err instanceof Error ? err.message : "";
        return reply.status(409).send({
          error: motivo.includes("username") ? "username_en_uso" : "email_en_uso",
        });
      }
      throw err;
    }
  });

  // --- Aprobación / rechazo ------------------------------------------------

  app.patch("/api/admin/autores/:id/estado", async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) return sendValidationError(reply, params.error);
    const body = estadoSchema.safeParse(request.body);
    if (!body.success) return sendValidationError(reply, body.error);

    const autor = await obtenerAutor(params.data.id);
    if (!autor) return reply.status(404).send({ error: "no_encontrado" });

    // La aprobación exige el perfil completo del autor; sin él no se
    // actualiza ni se envía el correo.
    if (body.data.estado === "activo" && !perfilCompleto(autor)) {
      return reply.status(409).send({ error: "perfil_incompleto" });
    }

    const actualizados = await db
      .update(admins)
      .set({ estado: body.data.estado })
      .where(and(eq(admins.id, params.data.id), eq(admins.rol, "autor")))
      .returning();
    const actualizado = actualizados[0]!;

    // Aviso por correo solo en los dos desenlaces definitivos.
    if (body.data.estado === "activo") {
      await enviarCorreo({
        destinatario: actualizado.email,
        asunto: ASUNTO_APROBADA,
        cuerpoHtml: plantillaCuentaAprobada(
          actualizado.username ?? actualizado.email,
        ),
      });
    } else if (body.data.estado === "rechazado") {
      await enviarCorreo({
        destinatario: actualizado.email,
        asunto: ASUNTO_RECHAZADA,
        cuerpoHtml: plantillaCuentaRechazada(),
      });
    }

    await writeAudit(request.admin?.id ?? null, "autor_estado", {
      id: params.data.id,
      estado: body.data.estado,
    });
    return reply.send({ ok: true, autor: datosAutor(actualizado) });
  });

  // --- Restablecimiento de contraseña -------------------------------------

  app.post("/api/admin/autores/:id/reset", async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) return sendValidationError(reply, params.error);
    const body = resetSchema.safeParse(request.body);
    if (!body.success) return sendValidationError(reply, body.error);

    const actualizados = await db
      .update(admins)
      .set({
        passwordHash: await hashPassword(body.data.password),
        credencialesProvisionales: true,
      })
      .where(and(eq(admins.id, params.data.id), eq(admins.rol, "autor")))
      .returning({ id: admins.id });
    if (actualizados.length === 0) {
      return reply.status(404).send({ error: "no_encontrado" });
    }

    // La rotación invalida las sesiones abiertas de esa cuenta. La contraseña
    // NO se envía por correo: la comunica el admin por fuera.
    await db.delete(sessions).where(eq(sessions.adminId, params.data.id));

    await writeAudit(request.admin?.id ?? null, "autor_reset", {
      id: params.data.id,
    });
    return reply.send({ ok: true });
  });

  app.post(
    "/api/admin/autores/:id/reenviar-verificacion",
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) return sendValidationError(reply, params.error);

      const autor = await obtenerAutor(params.data.id);
      if (!autor) return reply.status(404).send({ error: "no_encontrado" });
      if (autor.emailVerificado) {
        return reply.status(400).send({ error: "ya_verificado" });
      }
      if (autor.email.toLowerCase().endsWith(".invalid")) {
        return reply.status(400).send({ error: "email_provisional" });
      }

      const token = await crearTokenEmail(autor.id, "verificacion");
      await enviarCorreo({
        destinatario: autor.email,
        asunto: ASUNTO_VERIFICACION,
        cuerpoHtml: plantillaVerificacion(token),
      });
      await writeAudit(request.admin?.id ?? null, "verificacion_reenviada", {
        id: autor.id,
      });
      return reply.send({ ok: true });
    },
  );

  // --- Bandeja de salida de correos (outbox) -------------------------------

  app.get("/api/admin/emails", async (request, reply) => {
    const parsed = emailsQuerySchema.safeParse(request.query);
    if (!parsed.success) return sendValidationError(reply, parsed.error);

    const correos = await db
      .select({
        id: emails.id,
        destinatario: emails.destinatario,
        asunto: emails.asunto,
        estado: emails.estado,
        creadoEn: emails.creadoEn,
        enviadoEn: emails.enviadoEn,
      })
      .from(emails)
      .orderBy(desc(emails.creadoEn))
      .limit(parsed.data.limit);

    return reply.send({ correos });
  });

  app.get("/api/admin/emails/:id", async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) return sendValidationError(reply, params.error);

    const rows = await db
      .select()
      .from(emails)
      .where(eq(emails.id, params.data.id))
      .limit(1);
    const correo = rows[0];
    if (!correo) return reply.status(404).send({ error: "no_encontrado" });

    return reply.send({ correo });
  });
};
