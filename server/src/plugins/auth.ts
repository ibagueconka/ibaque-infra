import type { FastifyReply, FastifyRequest } from "fastify";
import type { Admin } from "../db/schema.js";
import { resolveSession, SESSION_COOKIE } from "../services/sessions.js";

/**
 * Resuelve la sesión y aplica las respuestas de error pertinentes
 * (401 sin sesión, 403 si la cuenta está rechazada o suspendida). Devuelve
 * el admin autenticado o null si ya se envió la respuesta de error.
 */
async function sesionActiva(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<Admin | null> {
  const token = request.cookies[SESSION_COOKIE];
  const admin = token ? await resolveSession(token) : null;
  if (!admin) {
    reply.status(401).send({ error: "no_autenticado" });
    return null;
  }
  // «pendiente» sí puede usar la API (rellena su perfil); «rechazado» no.
  if (admin.estado !== "activo" && admin.estado !== "pendiente") {
    reply.status(403).send({ error: "cuenta_suspendida" });
    return null;
  }
  request.admin = admin;
  return admin;
}

/** preHandler: exige sesión vigente de una cuenta activa o pendiente. */
export async function requireAuth(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const admin = await sesionActiva(request, reply);
  if (!admin) return reply;
}

/** preHandler: exige sesión vigente, cuenta activa y rol «admin». */
export async function requireAdmin(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const admin = await sesionActiva(request, reply);
  if (!admin) return reply;
  // Primero el rol: un autor (aunque esté pendiente) no tiene permiso de
  // panel por muy activo que esté. El estado solo lo paga un admin.
  if (admin.rol !== "admin") {
    return reply.status(403).send({ error: "sin_permiso" });
  }
  // El panel solo admite cuentas activas.
  if (admin.estado !== "activo") {
    return reply.status(403).send({ error: "cuenta_suspendida" });
  }
}
