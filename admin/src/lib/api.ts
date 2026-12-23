/** Cliente mínimo de la API: reenvía la cookie de sesión httpOnly. */

const API_URL = process.env.API_URL ?? "http://127.0.0.1:3000";

export const SESSION_COOKIE = "ibaque_session";

/** ¿Llega cookie de sesión en la petición del navegador? */
export function hasSession(request: Request): boolean {
  return request.headers.get("cookie")?.includes(`${SESSION_COOKIE}=`) ?? false;
}

/** Llama a la API reenviando las cabeceras de cookie del navegador. */
export async function apiFetch(
  path: string,
  request: Request,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  const cookie = request.headers.get("cookie");
  if (cookie) headers.set("cookie", cookie);
  // Solo las cadenas van como JSON: FormData (multipart) debe conservar su
  // propio content-type con el boundary, que lo pone el fetch al enviarlo.
  if (typeof init.body === "string" && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return fetch(`${API_URL}${path}`, { ...init, headers });
}

/** Redirección 303 (POST → GET). */
export function redirect303(location: string): Response {
  return new Response(null, { status: 303, headers: { location } });
}

/** Redirige copiando las cabeceras Set-Cookie que devolvió la API. */
export function redirectWithApiCookies(
  location: string,
  apiResponse: Response,
): Response {
  const response = new Response(null, {
    status: 303,
    headers: { location },
  });
  for (const cookie of apiResponse.headers.getSetCookie()) {
    response.headers.append("set-cookie", cookie);
  }
  return response;
}
