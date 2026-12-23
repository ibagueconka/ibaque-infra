import { eq } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { db } from "../db/index.js";
import { admins } from "../db/schema.js";
import type { Admin } from "../db/schema.js";
import {
  ASUNTO_VERIFICACION,
  plantillaVerificacion,
} from "../lib/emailTemplates.js";
import { isUniqueViolation } from "../lib/errors.js";
import type { FotoValidada } from "../lib/foto.js";
import { comprobarFoto } from "../lib/foto.js";
import { leerFormulario } from "../lib/multipart.js";
import {
  MANIFIESTO_VERSION,
  NORMAS_VERSION,
  aceptacionExplicita,
  perfilCompleto,
  validarBio,
} from "../lib/perfil.js";
import { limiter } from "../lib/rate.js";
import {
  credencialesSchema,
  loginSchema,
  normalizeEmail,
  registroSchema,
  sendValidationError,
  verificarSchema,
} from "../lib/validation.js";
import { requireAuth } from "../plugins/auth.js";
import {
  createAdmin,
  discardPassword,
  emailEnUso,
  getAdminByEmail,
  getAdminByIdentifier,
  hashPassword,
  usernameDesdeEmail,
  usernameEnUso,
  verifyPassword,
} from "../services/admins.js";
import { writeAudit } from "../services/audit.js";
import { crearTokenEmail, usarTokenEmail } from "../services/emailTokens.js";
import { enviarCorreo } from "../services/mailer.js";
import {
  SESSION_COOKIE,
  clearSessionCookie,
  createSession,
  destroyOtherSessions,
  destroySession,
  resolveSession,
  sessionCookieOptions,
} from "../services/sessions.js";

function publicAdmin(admin: Admin) {
  return {
    id: admin.id,
    nombre: admin.nombre,
    email: admin.email,
    username: admin.username,
    rol: admin.rol,
    estado: admin.estado,
    credencialesProvisionales: admin.credencialesProvisionales,
    emailVerificado: admin.emailVerificado,
    perfilCompleto: perfilCompleto(admin),
  };
}

/** preHandler extra para rutas que exigen sesión (ya resuelta por requireAuth). */
function adminSesion(request: { admin?: Admin }) {
  return request.admin ?? null;
}

export const authRoutes: FastifyPluginAsync = async (app) => {
  app.post("/api/auth/login", { ...limiter(5) }, async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) return sendValidationError(reply, parsed.error);

    const { identificador, password } = parsed.data;
    const admin = await getAdminByIdentifier(identificador);
    const passwordOk = admin
      ? await verifyPassword(admin.passwordHash, password)
      : await discardPassword(password);

    if (!admin || !passwordOk) {
      await writeAudit(null, "login_fallido", { identificador });
      return reply.status(401).send({ error: "credenciales_invalidas" });
    }

    // Credenciales correctas pero cuenta rechazada: sin sesión. La cuenta
    // «pendiente» sí entra: debe completar su perfil (bio, foto, manifiesto).
    if (admin.estado === "rechazado") {
      await writeAudit(admin.id, "login_rechazado", {});
      return reply.status(403).send({ error: "cuenta_rechazada" });
    }

    const { token } = await createSession(admin.id);
    reply.setCookie(SESSION_COOKIE, token, sessionCookieOptions());
    await writeAudit(admin.id, "login_ok", {});
    return reply.send({ ok: true, admin: publicAdmin(admin) });
  });

  app.post("/api/auth/logout", async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE];
    if (token) {
      const admin = await resolveSession(token);
      const destroyed = await destroySession(token);
      if (admin && destroyed) await writeAudit(admin.id, "logout", {});
    }
    clearSessionCookie(reply);
    return reply.send({ ok: true });
  });

  app.get(
    "/api/auth/me",
    { preHandler: requireAuth },
    async (request, reply) => {
      const admin = request.admin;
      if (!admin) return reply.status(401).send({ error: "no_autenticado" });
      return reply.send({ admin: publicAdmin(admin) });
    },
  );

  // --- Perfil del autor: bio, fotografía y manifiesto (Fase 4.8) ----------

  app.put(
    "/api/auth/perfil",
    { preHandler: requireAuth, ...limiter(10) },
    async (request, reply) => {
      const admin = adminSesion(request);
      if (!admin) return reply.status(401).send({ error: "no_autenticado" });

      // Sin correo verificado no se recolecta ningún dato del perfil.
      if (!admin.emailVerificado) {
        return reply.status(403).send({ error: "email_no_verificado" });
      }

      const { campos, foto } = await leerFormulario(request);

      const bio = validarBio(campos.bio);
      if (!bio.ok) return reply.status(400).send({ error: bio.error });

      // Las normas solo se aceptan una vez; después no hace falta repetirlas.
      if (
        admin.normasAceptadasEn === null &&
        !aceptacionExplicita(campos.normas)
      ) {
        return reply.status(400).send({ error: "normas_requeridas" });
      }

      // El manifiesto solo se exige la primera vez; luego se ignora.
      let manifiestoVersion = admin.manifiestoVersion;
      let manifiestoAceptadoEn = admin.manifiestoAceptadoEn;
      if (admin.manifiestoAceptadoEn === null) {
        if (!campos.manifiesto || campos.manifiesto.trim() === "") {
          return reply.status(400).send({ error: "manifiesto_requerido" });
        }
        if (campos.manifiestoVersion !== MANIFIESTO_VERSION) {
          return reply.status(400).send({ error: "manifiesto_version" });
        }
        manifiestoVersion = MANIFIESTO_VERSION;
        manifiestoAceptadoEn = new Date();
      }

      // La foto es obligatoria solo si la cuenta todavía no tiene una.
      let fotoGuardada: FotoValidada | null = null;
      if (foto) {
        const resultadoFoto = comprobarFoto(foto.datos);
        if (!resultadoFoto.ok) {
          return reply.status(400).send({ error: resultadoFoto.error });
        }
        fotoGuardada = resultadoFoto.foto;
      } else if (admin.foto === null) {
        return reply.status(400).send({ error: "foto_requerida" });
      }

      const [actualizado] = await db
        .update(admins)
        .set({
          bio: bio.bio,
          normasAceptadasEn: admin.normasAceptadasEn ?? new Date(),
          manifiestoVersion,
          manifiestoAceptadoEn,
          ...(fotoGuardada
            ? { foto: fotoGuardada.datos, fotoMime: fotoGuardada.mime }
            : {}),
        })
        .where(eq(admins.id, admin.id))
        .returning();

      await writeAudit(admin.id, "perfil_actualizado", {
        bio: true,
        foto: fotoGuardada !== null,
        normas: admin.normasAceptadasEn === null,
        manifiesto: admin.manifiestoAceptadoEn === null,
      });
      return reply.send({ ok: true, admin: publicAdmin(actualizado!) });
    },
  );

  app.get(
    "/api/auth/perfil",
    { preHandler: requireAuth },
    async (request, reply) => {
      const admin = adminSesion(request);
      if (!admin) return reply.status(401).send({ error: "no_autenticado" });
      return reply.send({
        admin: {
          ...publicAdmin(admin),
          bio: admin.bio,
          tieneFoto: admin.foto !== null,
          normasAceptadasEn: admin.normasAceptadasEn,
          manifiestoVersion: admin.manifiestoVersion,
          manifiestoAceptadoEn: admin.manifiestoAceptadoEn,
        },
        manifiestoVersionActual: MANIFIESTO_VERSION,
        normasVersionActual: NORMAS_VERSION,
      });
    },
  );

  app.get(
    "/api/auth/perfil/foto",
    { preHandler: requireAuth },
    async (request, reply) => {
      const admin = adminSesion(request);
      if (!admin) return reply.status(401).send({ error: "no_autenticado" });
      if (!admin.foto) return reply.status(404).send({ error: "foto_ausente" });
      return reply
        .header("content-type", admin.fotoMime ?? "application/octet-stream")
        .send(admin.foto);
    },
  );

  // --- Registro público de autor (pendiente de aprobación) ----------------

  app.post("/api/auth/registro", { ...limiter(5) }, async (request, reply) => {
    const bruto = (request.body ?? {}) as Record<string, unknown>;

    // Cebo anti-bots: si el campo oculto viene relleno, éxito simulado
    // sin persistir nada.
    if (typeof bruto.sitio === "string" && bruto.sitio.trim() !== "") {
      return reply.status(202).send({ ok: true });
    }

    const parsed = registroSchema.safeParse(request.body);
    if (!parsed.success) return sendValidationError(reply, parsed.error);

    const email = normalizeEmail(parsed.data.email);

    // Anti-enumeración: si el correo o el username ya existen, se responde
    // igual que si se hubiera creado.
    if (await getAdminByEmail(email)) {
      return reply.status(202).send({ ok: true });
    }
    if (parsed.data.username && (await usernameEnUso(parsed.data.username))) {
      return reply.status(202).send({ ok: true });
    }

    try {
      const username = parsed.data.username ?? (await usernameDesdeEmail(email));
      const admin = await createAdmin(
        email,
        parsed.data.nombre,
        parsed.data.password,
        {
          username,
          rol: "autor",
          estado: "pendiente",
          emailVerificado: false,
          credencialesProvisionales: false,
          normasAceptadasEn: new Date(),
        },
      );

      const token = await crearTokenEmail(admin.id, "verificacion");
      await enviarCorreo({
        destinatario: email,
        asunto: ASUNTO_VERIFICACION,
        cuerpoHtml: plantillaVerificacion(token),
      });
      await writeAudit(null, "registro_solicitado", { email });
      return reply.status(202).send({ ok: true });
    } catch (err) {
      // Carrera entre la comprobación y el alta: mismo resultado simulado.
      if (isUniqueViolation(err)) return reply.status(202).send({ ok: true });
      throw err;
    }
  });

  // --- Verificación de correo ---------------------------------------------

  app.post(
    "/api/auth/verificar",
    { ...limiter(10) },
    async (request, reply) => {
      const parsed = verificarSchema.safeParse(request.body);
      if (!parsed.success) return sendValidationError(reply, parsed.error);

      const adminId = await usarTokenEmail(parsed.data.token);
      if (!adminId) return reply.status(400).send({ error: "token_invalido" });

      await db
        .update(admins)
        .set({ emailVerificado: true })
        .where(eq(admins.id, adminId));
      await writeAudit(adminId, "email_verificado", {});
      return reply.send({ ok: true });
    },
  );

  app.post(
    "/api/auth/reenviar-verificacion",
    { preHandler: requireAuth, ...limiter(5) },
    async (request, reply) => {
      const admin = adminSesion(request);
      if (!admin) return reply.status(401).send({ error: "no_autenticado" });
      if (admin.emailVerificado) {
        return reply.status(400).send({ error: "ya_verificado" });
      }
      // Correo ficticio (RFC 2606): enviarle la verificación no tiene sentido.
      if (admin.email.toLowerCase().endsWith(".invalid")) {
        return reply.status(400).send({ error: "email_provisional" });
      }

      const token = await crearTokenEmail(admin.id, "verificacion");
      await enviarCorreo({
        destinatario: admin.email,
        asunto: ASUNTO_VERIFICACION,
        cuerpoHtml: plantillaVerificacion(token),
      });
      return reply.send({ ok: true });
    },
  );

  // --- Cambio de credenciales (registro provisional / password) -----------

  app.patch(
    "/api/auth/credenciales",
    { preHandler: requireAuth, ...limiter(10) },
    async (request, reply) => {
      const admin = adminSesion(request);
      if (!admin) return reply.status(401).send({ error: "no_autenticado" });

      const parsed = credencialesSchema.safeParse(request.body);
      if (!parsed.success) return sendValidationError(reply, parsed.error);

      const username = parsed.data.username;
      const email = normalizeEmail(parsed.data.email);

      if (await usernameEnUso(username, admin.id)) {
        return reply.status(409).send({ error: "username_en_uso" });
      }
      if (await emailEnUso(email, admin.id)) {
        return reply.status(409).send({ error: "email_en_uso" });
      }

      const emailCambiado = email !== admin.email;
      let actualizado: Admin;
      try {
        const [fila] = await db
          .update(admins)
          .set({
            username,
            email,
            passwordHash: await hashPassword(parsed.data.password),
            credencialesProvisionales: false,
            ...(emailCambiado ? { emailVerificado: false } : {}),
          })
          .where(eq(admins.id, admin.id))
          .returning();
        actualizado = fila!;
      } catch (err) {
        if (isUniqueViolation(err)) {
          const motivo = err instanceof Error ? err.message : "";
          return reply.status(409).send({
            error: motivo.includes("username") ? "username_en_uso" : "email_en_uso",
          });
        }
        throw err;
      }

      if (emailCambiado) {
        const token = await crearTokenEmail(admin.id, "verificacion");
        await enviarCorreo({
          destinatario: email,
          asunto: ASUNTO_VERIFICACION,
          cuerpoHtml: plantillaVerificacion(token),
        });
      }

      // La contraseña cambia siempre en este endpoint: las demás sesiones de
      // la cuenta quedan fuera (la actual se conserva; ver destroyOtherSessions).
      const sesionesCerradas = await destroyOtherSessions(
        admin.id,
        request.cookies[SESSION_COOKIE],
      );

      await writeAudit(admin.id, "credenciales_cambiadas", {
        username,
        emailCambiado,
        sesionesCerradas,
      });
      return reply.send({ ok: true, admin: publicAdmin(actualizado) });
    },
  );
};
