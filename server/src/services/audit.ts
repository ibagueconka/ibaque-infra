import { db } from "../db/index.js";
import { auditLog } from "../db/schema.js";

/**
 * Registra una acción administrativa. La trazabilidad nunca debe
 * interrumpir la operación principal.
 */
export async function writeAudit(
  adminId: number | null,
  accion: string,
  detalle: Record<string, unknown> = {},
): Promise<void> {
  try {
    await db.insert(auditLog).values({ adminId, accion, detalle });
  } catch {
    // se ignora: no tumbar la respuesta por un fallo de auditoría
  }
}
