import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import { and, eq, ne } from "drizzle-orm";
import { db } from "../db/index.js";
import { admins } from "../db/schema.js";
import type { Admin } from "../db/schema.js";
import { normalizeEmail } from "../lib/validation.js";

/** Hash argon2id para igualar tiempos cuando el correo no existe. */
let dummyHash: string | undefined;

/** Opciones del alta; por defecto crea un administrador del panel verificado. */
export interface ExtrasAlta {
  username?: string | null;
  rol?: "admin" | "autor";
  estado?: "activo" | "pendiente" | "rechazado";
  emailVerificado?: boolean;
  credencialesProvisionales?: boolean;
  // Perfil del autor (Fase 4.8): biografía, fotografía y normas aceptadas.
  bio?: string | null;
  foto?: Buffer | null;
  fotoMime?: string | null;
  normasAceptadasEn?: Date | null;
}

export async function getAdminByEmail(email: string): Promise<Admin | null> {
  const rows = await db
    .select()
    .from(admins)
    .where(eq(admins.email, normalizeEmail(email)))
    .limit(1);
  return rows[0] ?? null;
}

/** Hash argon2id de una contraseña nueva. */
export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id });
}

/** ¿Ya otra cuenta (distinta de `excluidoId`) usa este username? */
export async function usernameEnUso(
  username: string,
  excluidoId?: number,
): Promise<boolean> {
  const rows = await db
    .select({ id: admins.id })
    .from(admins)
    .where(
      and(
        eq(admins.username, username.trim().toLowerCase()),
        excluidoId === undefined ? undefined : ne(admins.id, excluidoId),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** ¿Ya otra cuenta (distinta de `excluidoId`) usa este correo? */
export async function emailEnUso(
  email: string,
  excluidoId?: number,
): Promise<boolean> {
  const rows = await db
    .select({ id: admins.id })
    .from(admins)
    .where(
      and(
        eq(admins.email, normalizeEmail(email)),
        excluidoId === undefined ? undefined : ne(admins.id, excluidoId),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/**
 * Username por defecto en un registro: parte local del correo en minúsculas
 * (reducida a [a-z0-9-]) con sufijo numérico si ya está ocupado.
 */
export async function usernameDesdeEmail(email: string): Promise<string> {
  const local = normalizeEmail(email).split("@")[0] ?? "";
  const base =
    local
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30)
      .replace(/-+$/, "") || "autor";

  let candidato = base;
  let sufijo = 2;
  while (await usernameEnUso(candidato)) {
    const cola = `-${sufijo}`;
    candidato = `${base.slice(0, 30 - cola.length)}${cola}`;
    sufijo += 1;
  }
  return candidato;
}

/**
 * Login con correo o username: trim + minúsculas; primero el correo exacto y,
 * si no existe, el username exacto.
 */
export async function getAdminByIdentifier(
  identificador: string,
): Promise<Admin | null> {
  const valor = identificador.trim().toLowerCase();
  const porEmail = await getAdminByEmail(valor);
  if (porEmail) return porEmail;

  const rows = await db
    .select()
    .from(admins)
    .where(eq(admins.username, valor))
    .limit(1);
  return rows[0] ?? null;
}

export async function createAdmin(
  email: string,
  nombre: string,
  password: string,
  extras: ExtrasAlta = {},
): Promise<Admin> {
  const passwordHash = await hashPassword(password);
  const rows = await db
    .insert(admins)
    .values({
      email: normalizeEmail(email),
      nombre,
      passwordHash,
      username: extras.username ?? null,
      rol: extras.rol ?? "admin",
      estado: extras.estado ?? "activo",
      emailVerificado: extras.emailVerificado ?? true,
      credencialesProvisionales: extras.credencialesProvisionales ?? false,
      bio: extras.bio ?? null,
      foto: extras.foto ?? null,
      fotoMime: extras.fotoMime ?? null,
      normasAceptadasEn: extras.normasAceptadasEn ?? null,
    })
    .returning();
  return rows[0]!;
}

export async function verifyPassword(
  passwordHash: string,
  password: string,
): Promise<boolean> {
  try {
    return await argon2.verify(passwordHash, password);
  } catch {
    return false;
  }
}

/** Consumo de tiempo equivalente a verificar una contraseña inexistente. */
export async function discardPassword(password: string): Promise<false> {
  dummyHash ??= await argon2.hash(randomUUID(), { type: argon2.argon2id });
  await verifyPassword(dummyHash, password);
  return false;
}
