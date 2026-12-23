import type { FastifyRequest } from "fastify";
import { FotoInvalida } from "./foto.js";

export interface Formulario {
  /** Campos de texto del formulario (siempre como string). */
  campos: Record<string, string>;
  /** Fichero «foto», si venía incluido (aún sin validar). */
  foto?: { nombre: string; mime: string; datos: Buffer };
}

/**
 * Lee un `multipart/form-data` campo a campo y bufferiza la fotografía.
 * El límite de 2 MB del plugin se traduce al error `foto_tamano` para no
 * dejar que un fichero grande se recolecte.
 */
export async function leerFormulario(
  request: FastifyRequest,
): Promise<Formulario> {
  const campos: Record<string, string> = {};
  let foto: Formulario["foto"];

  try {
    for await (const parte of request.parts()) {
      if (parte.type === "field") {
        campos[parte.fieldname] = String(parte.value);
        continue;
      }
      if (parte.fieldname === "foto" && !foto) {
        foto = {
          nombre: parte.filename,
          mime: parte.mimetype,
          datos: await parte.toBuffer(),
        };
      } else {
        // Otro fichero: se drena para no bloquear la lectura del multipart.
        parte.file.resume();
      }
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err as { code?: string }).code === "FST_REQ_FILE_TOO_LARGE"
    ) {
      throw new FotoInvalida("foto_tamano");
    }
    throw err;
  }

  return { campos, foto };
}
