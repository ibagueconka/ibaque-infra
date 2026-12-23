import cookie from "@fastify/cookie";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import Fastify from "fastify";
import { registerCors } from "./lib/cors.js";
import { MAX_FOTO_BYTES } from "./lib/foto.js";
import { registerSecurityHeaders } from "./lib/headers.js";
import { trustProxySetting } from "./lib/proxy.js";
import { globalRateMax } from "./lib/rate.js";
import { adminRoutes } from "./routes/admin.js";
import { articleRoutes } from "./routes/articles.js";
import { authRoutes } from "./routes/auth.js";
import { autoresRoutes } from "./routes/autores.js";
import { contactRoutes } from "./routes/contact.js";
import { healthRoutes } from "./routes/health.js";
import { subscribeRoutes } from "./routes/subscribe.js";
import { sistemaRoutes } from "./routes/sistema.js";

export async function buildApp() {
  const app = Fastify({
    logger: process.env.NODE_ENV !== "test",
    // TRUST_PROXY=true (Fase 5, detrás de Caddy): la IP real del cliente llega
    // en X-Forwarded-For y el límite de tasa y los logs deben usarla.
    trustProxy: trustProxySetting(),
  });

  // Las cabeceras de seguridad van ANTES del CORS porque el preflight
  // cortocircuita en su propio hook (no se ejecutarían los siguientes).
  // Ambos antes del rate limit para que también las respuestas de error
  // (4xx/5xx) que vea el navegador lleven CORS y cabeceras de seguridad.
  registerSecurityHeaders(app);
  registerCors(app);

  await app.register(cookie);
  // Multipart para el perfil del autor y el alta de autores: el límite de
  // fichero (2 MB) se traduce en el error foto_tamano.
  await app.register(multipart, {
    limits: { fileSize: MAX_FOTO_BYTES, fields: 32 },
  });
  await app.register(rateLimit, {
    global: true,
    max: globalRateMax,
    timeWindow: "1 minute",
  });

  await app.register(healthRoutes);
  await app.register(authRoutes);
  await app.register(contactRoutes);
  await app.register(subscribeRoutes);
  await app.register(articleRoutes);
  await app.register(adminRoutes);
  await app.register(autoresRoutes);
  await app.register(sistemaRoutes);

  return app;
}
