import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lt, ne } from "drizzle-orm";
import type { FastifyReply } from "fastify";
import { db } from "../db/index.js";
import { admins, sessions } from "../db/schema.js";
import type { Admin } from "../db/schema.js";

export const SESSION_COOKIE = "ibaque_session";

const TTL_HOURS = Number(process.env.SESSION_TTL_HOURS ?? 168);

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: TTL_HOURS * 3600,
  };
}

/** Crea una sesión y devuelve el token crudo (solo se persiste su hash). */
export async function createSession(
  adminId: number,
): Promise<{ token: string; expiraEn: Date }> {
  // Limpieza de sesiones vencidas en cada inicio de sesión
  await db.delete(sessions).where(lt(sessions.expiraEn, new Date()));

  const token = randomBytes(32).toString("base64url");
  const expiraEn = new Date(Date.now() + TTL_HOURS * 3600 * 1000);
  await db
    .insert(sessions)
    .values({ tokenHash: hashToken(token), adminId, expiraEn });
  return { token, expiraEn };
}

/** Resuelve el token de cookie a administrador vigente, o null. */
export async function resolveSession(token: string): Promise<Admin | null> {
  const rows = await db
    .select({ admin: admins })
    .from(sessions)
    .innerJoin(admins, eq(sessions.adminId, admins.id))
    .where(
      and(
        eq(sessions.tokenHash, hashToken(token)),
        gt(sessions.expiraEn, new Date()),
      ),
    )
    .limit(1);

  return rows[0]?.admin ?? null;
}

/** Elimina la sesión (logout). Devuelve true si existía. */
export async function destroySession(token: string): Promise<boolean> {
  const deleted = await db
    .delete(sessions)
    .where(eq(sessions.tokenHash, hashToken(token)))
    .returning({ id: sessions.id });
  return deleted.length > 0;
}

/**
 * Cierra todas las sesiones de una cuenta salvo la indicada. Se usa al
 * cambiar la contraseña: los dispositivos con la sesión anterior quedan
 * fuera y la del cambio se conserva. Devuelve cuántas se cerraron.
 */
export async function destroyOtherSessions(
  adminId: number,
  tokenActual?: string,
): Promise<number> {
  const conservar = tokenActual ? hashToken(tokenActual) : null;
  const borradas = await db
    .delete(sessions)
    .where(
      conservar
        ? and(eq(sessions.adminId, adminId), ne(sessions.tokenHash, conservar))
        : eq(sessions.adminId, adminId),
    )
    .returning({ id: sessions.id });
  return borradas.length;
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { path: "/" });
}
