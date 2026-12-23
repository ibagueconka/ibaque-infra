import { z } from "zod";
import type { FastifyReply } from "fastify";

export const emailSchema = z.email().max(255);

export const loginSchema = z.object({
  identificador: z.string().min(1).max(320),
  password: z.string().min(1).max(200),
});

/** Username en minúsculas: letras, dígitos y guiones intermedios. */
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(30)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "username inválido");

export const registroSchema = z.object({
  nombre: z.string().trim().min(2).max(100),
  email: emailSchema,
  username: usernameSchema.optional(),
  password: z.string().min(10).max(200),
  // Aceptación expresa de las normas de publicación en el alta.
  normas: z.literal(true),
  sitio: z.string().max(200).optional(), // cebo anti-bots
});

export const credencialesSchema = z.object({
  username: usernameSchema,
  email: emailSchema,
  password: z.string().min(10).max(200),
});

export const verificarSchema = z.object({
  token: z.string().min(10).max(200),
});

export const autoresCrearSchema = z.object({
  nombre: z.string().trim().min(2).max(100),
  email: emailSchema,
  username: usernameSchema,
  password: z.string().min(10).max(200),
});

export const autoresQuerySchema = z.object({
  estado: z.enum(["activo", "pendiente", "rechazado"]).optional(),
});

export const emailsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const resetSchema = z.object({
  password: z.string().min(10).max(200),
});

export const contactSchema = z.object({
  nombre: z.string().trim().min(2).max(120),
  email: emailSchema,
  telefono: z.string().trim().min(7).max(50).optional(),
  mensaje: z.string().trim().min(5).max(2000),
  origen: z.enum(["blog", "institucional"]).optional(),
});

export const subscribeSchema = z.object({
  email: emailSchema,
  website: z.string().max(200).optional(), // cebo anti-bots
});

export const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const idParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

/** Estado de un suscriptor del boletín. */
export const subscriberEstadoSchema = z.object({
  estado: z.enum(["activo", "baja"]),
});

/** Estado de una cuenta de autor (gestionado por el panel). */
export const estadoSchema = z.object({
  estado: z.enum(["activo", "pendiente", "rechazado"]),
});

export const leidoSchema = z.object({
  leido: z.boolean(),
});

export const createSubscriberSchema = z.object({
  email: emailSchema,
});

export const commentSchema = z.object({
  nombre: z.string().trim().min(2).max(120),
  email: emailSchema,
  mensaje: z.string().trim().min(5).max(2000),
  website: z.string().max(200).optional(), // cebo anti-bots
});

export const ratingSchema = z.object({
  rating: z.number().int().min(1).max(5),
});

export const slugParamSchema = z.object({
  slug: z
    .string()
    .min(1)
    .max(200)
    .regex(/^[a-z0-9][a-z0-9-]*$/, "slug inválido"),
});

export const comentarioEstadoSchema = z.object({
  estado: z.enum(["aprobado", "pendiente", "rechazado"]),
});

export const moderacionSchema = z.object({
  moderacion: z.enum(["directa", "aprobacion"]),
});

export const comentarioQuerySchema = paginationSchema.extend({
  estado: z.enum(["aprobado", "pendiente", "rechazado"]).optional(),
  slug: z.string().min(1).max(200).optional(),
});

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function sendValidationError(reply: FastifyReply, error: z.ZodError) {
  return reply.status(400).send({
    error: "validacion_fallida",
    issues: error.issues.map((issue) => ({
      campo: issue.path.join("."),
      mensaje: issue.message,
    })),
  });
}
