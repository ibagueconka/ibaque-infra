import { defineMiddleware } from "astro:middleware";
import { SESSION_COOKIE, apiFetch, hasSession, redirect303 } from "./lib/api";
import type { Usuario } from "./lib/types";

/** Rutas accesibles sin cookie de sesión. */
const RUTAS_PUBLICAS = new Set([
  "/login",
  "/solicitar",
  "/verificar",
  "/normas-de-uso",
  "/manifiesto",
  "/actions/login",
  "/actions/solicitar",
]);

/** Rutas permitidas a quien aún tiene credenciales provisionales. */
const RUTAS_PROVISIONALES = new Set([
  "/credenciales",
  "/actions/credenciales",
  "/actions/reenviar",
  "/actions/logout",
]);

/** Rutas permitidas a un autor (además de las públicas y provisionales). */
const RUTAS_AUTOR = new Set([
  "/",
  "/perfil",
  "/actions/perfil",
  "/perfil/foto",
  ...RUTAS_PROVISIONALES,
]);

/**
 * Rutas por las que puede pasar un autor cuyo correo aún no está verificado
 * (destino de la fuerza: /verificar, que además ofrece el reenvío). Incluye
 * /credenciales: quien acaba de cambiar el correo aterriza allí y ve el aviso
 * de éxito y el panel de reenvío en lugar de rebotar a /verificar.
 */
const RUTAS_SIN_VERIFICAR = new Set([
  "/verificar",
  "/credenciales",
  "/actions/credenciales",
  "/actions/reenviar",
  "/actions/logout",
  "/normas-de-uso",
  "/manifiesto",
]);

/**
 * Rutas por las que puede pasar un autor verificado con el perfil aún
 * incompleto (destino de la fuerza: /perfil, desde donde se completa).
 */
const RUTAS_SIN_PERFIL = new Set([
  "/perfil",
  "/actions/perfil",
  "/perfil/foto",
  "/actions/logout",
  "/normas-de-uso",
  "/manifiesto",
]);

/** Recursos estáticos (y herramientas de desarrollo de Vite): no se validan. */
function esRecurso(pathname: string): boolean {
  if (
    pathname.startsWith("/_astro") ||
    pathname.startsWith("/@") ||
    pathname.startsWith("/__")
  ) {
    return true;
  }
  const ultimo = pathname.slice(pathname.lastIndexOf("/") + 1);
  return ultimo.includes(".");
}

/**
 * 303 a /login copiando los Set-Cookie que devolvió la API. Si la API no ha
 * limpiado la cookie de sesión, la limpiamos aquí para evitar bucles de
 * redirección (borra el cookie en la respuesta y la siguiente petición ya
 * no tiene sesión).
 */
function sesionInvalida(api?: Response): Response {
  const respuesta = redirect303("/login");
  let limpio = false;
  if (api) {
    for (const cookie of api.headers.getSetCookie()) {
      respuesta.headers.append("set-cookie", cookie);
      if (cookie.startsWith(`${SESSION_COOKIE}=`)) limpio = true;
    }
  }
  if (!limpio) {
    respuesta.headers.append("set-cookie", `${SESSION_COOKIE}=; Max-Age=0; Path=/`);
  }
  return respuesta;
}

/**
 * Control de acceso del panel: exige sesión viva en la API, obliga a completar
 * las credenciales provisionales, a verificar el correo y a completar el
 * perfil (bio, foto, normas y manifiesto) antes de dejar al autor en su panel.
 */
export const onRequest = defineMiddleware(async (context, next) => {
  const pathname = context.url.pathname;

  // 1. Rutas públicas y recursos estáticos: pasan sin más comprobaciones.
  if (RUTAS_PUBLICAS.has(pathname) || esRecurso(pathname)) return next();

  // 2. Sin cookie de sesión no hay nada que comprobar.
  if (!hasSession(context.request)) return redirect303("/login");

  // 3. Con cookie, la API es la que dicta si la sesión sigue viva.
  let admin: Usuario | null = null;
  try {
    const me = await apiFetch("/api/auth/me", context.request);
    if (me.ok) {
      const data = (await me.json()) as { admin?: Usuario };
      admin = data.admin ?? null;
    }
    if (!admin) return sesionInvalida(me);
  } catch {
    // API inaccesible o respuesta inesperada: sesión inválida (sin bucles).
    return sesionInvalida();
  }
  context.locals.usuario = admin;

  // 4. Credenciales provisionales: obligatorio pasar por /credenciales.
  if (admin.credencialesProvisionales && !RUTAS_PROVISIONALES.has(pathname)) {
    return redirect303("/credenciales");
  }

  if (admin.rol !== "admin") {
    // 5. Primero la verificación del correo y luego el perfil. Con credenciales
    //    provisionales se resuelve este paso anterior (/credenciales ↔ /perfil
    //    se pasarían la pelota en bucle); al cambiarlas entran en vigor.
    const provisional = admin.credencialesProvisionales;

    // 5a. Sin correo verificado: a /verificar (desde ahí se reenvía el enlace).
    if (
      !provisional &&
      !admin.emailVerificado &&
      !RUTAS_SIN_VERIFICAR.has(pathname)
    ) {
      return redirect303("/verificar");
    }

    // 5b. Verificado pero perfil incompleto: a /perfil (bio, foto, normas y
    //     manifiesto). El destino y sus acciones siempre pasan: sin bucles.
    if (
      !provisional &&
      admin.emailVerificado &&
      !admin.perfilCompleto &&
      !RUTAS_SIN_PERFIL.has(pathname)
    ) {
      return redirect303("/perfil");
    }

    // 6. Un autor solo ve su inicio y su perfil (y sus acciones de sesión).
    if (!RUTAS_AUTOR.has(pathname)) return redirect303("/");
  }

  // 7. Administrador: acceso completo.
  return next();
});
