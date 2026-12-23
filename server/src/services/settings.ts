import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { appSettings } from "../db/schema.js";

/**
 * Ajustes de comentarios del blog (Fase 4.5).
 *
 * La clave `comentarios_moderacion` guarda el modo de publicación:
 * - "directa": los comentarios nuevos se publican al instante (por defecto).
 * - "aprobacion": los comentarios nuevos quedan pendientes de aprobación
 *   desde el panel. Solo afecta a los comentarios futuros.
 */
export type ModeracionComentarios = "directa" | "aprobacion";

const KEY_MODERACION = "comentarios_moderacion";

export async function getModeracionComentarios(): Promise<ModeracionComentarios> {
  const rows = await db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, KEY_MODERACION));
  return rows[0]?.value === "aprobacion" ? "aprobacion" : "directa";
}

export async function setModeracionComentarios(
  valor: ModeracionComentarios,
): Promise<void> {
  await db
    .insert(appSettings)
    .values({ key: KEY_MODERACION, value: valor })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: valor, updatedAt: new Date() },
    });
}
