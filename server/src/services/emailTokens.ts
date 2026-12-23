import { randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "../db/index.js";
import { emailTokens } from "../db/schema.js";
import { hashToken } from "./sessions.js";

/** Validez de los tokens de correo (verificación de cuenta). */
const VALIDEZ_HORAS = 24;

/**
 * Crea un token de correo y devuelve el valor crudo (solo se persiste su
 * hash sha256, igual que con las sesiones).
 */
export async function crearTokenEmail(
  adminId: number,
  tipo = "verificacion",
): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const expiraEn = new Date(Date.now() + VALIDEZ_HORAS * 3600 * 1000);
  await db
    .insert(emailTokens)
    .values({ adminId, tipo, tokenHash: hashToken(token), expiraEn });
  return token;
}

/**
 * Marca el token como usado (atómico: un solo UPDATE solo si sigue sin usar
 * y sin vencer) y devuelve su adminId; null si el token no vale.
 */
export async function usarTokenEmail(token: string): Promise<number | null> {
  const usados = await db
    .update(emailTokens)
    .set({ usoEn: new Date() })
    .where(
      and(
        eq(emailTokens.tokenHash, hashToken(token)),
        isNull(emailTokens.usoEn),
        gt(emailTokens.expiraEn, new Date()),
      ),
    )
    .returning({ adminId: emailTokens.adminId });
  return usados[0]?.adminId ?? null;
}
