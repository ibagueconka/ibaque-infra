import type { Admin } from "../db/schema.js";

/**
 * Versión vigente del manifiesto de autores. El formulario debe enviar
 * exactamente este valor para que la aceptación quede registrada.
 */
export const MANIFIESTO_VERSION = "2026.1";

/**
 * Versión vigente de las normas de uso. Se expone en el perfil para que la
 * casilla de aceptación muestre la misma versión que la página de normas.
 */
export const NORMAS_VERSION = "2026.1";

/**
 * Perfil completo de una cuenta de autor: todo lo que exige la aprobación
 * (correo verificado, biografía, fotografía y aceptaciones del manifiesto
 * y de las normas).
 */
export function perfilCompleto(
  autor: Pick<
    Admin,
    | "emailVerificado"
    | "bio"
    | "foto"
    | "manifiestoAceptadoEn"
    | "normasAceptadasEn"
  >,
): boolean {
  return Boolean(
    autor.emailVerificado &&
      autor.bio &&
      autor.foto &&
      autor.manifiestoAceptadoEn &&
      autor.normasAceptadasEn,
  );
}

export type ResultadoBio =
  | { ok: true; bio: string }
  | { ok: false; error: "bio_requerida" | "bio_invalida" };

/**
 * Valida la biografía del autor: requerida, 100–500 caracteres tras el
 * trim y sin etiquetas HTML (el texto se muestra tal cual en el blog).
 */
export function validarBio(valor: unknown): ResultadoBio {
  if (typeof valor !== "string" || valor.trim() === "") {
    return { ok: false, error: "bio_requerida" };
  }
  const bio = valor.trim();
  if (bio.length < 100 || bio.length > 500) {
    return { ok: false, error: "bio_invalida" };
  }
  if (/<[^>]*>/.test(bio)) {
    return { ok: false, error: "bio_invalida" };
  }
  return { ok: true, bio };
}

/**
 * ¿El campo llega como aceptación explícita? En multipart los valores son
 * texto: se admiten «true», «on» y «1».
 */
export function aceptacionExplicita(valor: unknown): boolean {
  if (valor === true) return true;
  if (typeof valor !== "string") return false;
  return ["true", "on", "1"].includes(valor.trim().toLowerCase());
}
