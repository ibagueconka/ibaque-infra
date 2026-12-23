import "dotenv/config";
import { procesarBoletin } from "../src/services/newsletter.js";

/**
 * Detección de artículos nuevos en el blog y envío del boletín a los
 * suscriptores activos. En producción lo programa cron cada 30 minutos
 * (`deploy/provision.sh`); en local: `BLOG_URL=... npm run newsletter:send`.
 * Sin `BLOG_URL` no hace nada.
 */
try {
  const resultado = await procesarBoletin();
  if (resultado.deshabilitado) {
    console.log("Sin BLOG_URL: boletín deshabilitado.");
  } else if (resultado.basados) {
    console.log(
      `Primera pasada: ${resultado.basados} artículos registrados ` +
        "como base (sin envío).",
    );
  } else {
    console.log(
      `Boletín: ${resultado.procesados} artículo(s) nuevo(s), ` +
        `${resultado.correos} correo(s) encolados.`,
    );
  }
} catch (err) {
  console.error("Boletín: fallo -", err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
