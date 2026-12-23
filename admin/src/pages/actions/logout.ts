import type { APIRoute } from "astro";
import { apiFetch, redirectWithApiCookies } from "../../lib/api";

export const POST: APIRoute = async ({ request }) => {
  const api = await apiFetch("/api/auth/logout", request, { method: "POST" });
  return redirectWithApiCookies("/login", api);
};
