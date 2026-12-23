import type { APIRoute } from "astro";
import { apiFetch, redirect303 } from "../../../lib/api";

/** Descarga CSV de todos los suscriptores (proxy con sesión). */
export const GET: APIRoute = async ({ request }) => {
  const api = await apiFetch("/api/admin/subscribers/export", request);
  if (api.status === 401) return redirect303("/login");

  const headers = new Headers({
    "content-type":
      api.headers.get("content-type") ?? "text/csv; charset=utf-8",
    "content-disposition":
      api.headers.get("content-disposition") ??
      'attachment; filename="suscriptores.csv"',
  });
  return new Response(api.body, { status: 200, headers });
};
