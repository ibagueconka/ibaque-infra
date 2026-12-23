import "dotenv/config";
import { reintentarCorreos } from "../src/services/mailer.js";

/**
 * Reintenta los correos «pendiente»/«error» de la bandeja de salida con
 * antigüedad entre 10 minutos y 24 horas. Sin `SMTP_HOST` no hace nada
 * (modo outbox). En producción lo programa cron en `deploy/provision.sh`;
 * en local: `npm run emails:retry`.
 */
const resultado = await reintentarCorreos();

if (!process.env.SMTP_HOST) {
  console.log("Sin SMTP_HOST (modo outbox): nada que reintentar.");
} else {
  console.log(
    `Reintento de correos: ${resultado.revisados} revisados, ` +
      `${resultado.enviados} enviados, ${resultado.fallos} con fallo.`,
  );
}
