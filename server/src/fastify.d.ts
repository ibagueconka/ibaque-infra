import type { Admin } from "./db/schema.js";

declare module "fastify" {
  interface FastifyRequest {
    /** Administrador autenticado; lo inyectan `requireAuth` y `requireAdmin`. */
    admin?: Admin;
  }
}

export {};
