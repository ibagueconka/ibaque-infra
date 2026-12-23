import "dotenv/config";
import { procesarMetricas } from "../src/services/guardian.js";

/**
 * Guardián de cuota: recibe el JSON de métricas que recolecta
 * `deploy/guardian.sh` (cron horario en el servidor) como único argumento,
 * evalúa los umbrales del tier gratuito de Oracle y deja los avisos en la
 * base de datos (panel «Sistema» + bandeja de salida).
 *
 *   npm run guardian -- '{"discoPct":42,...}'
 *
 * En el servidor: `docker compose exec -T api npm run guardian -- '<json>'`.
 */
const crudo = process.argv[2];
if (!crudo) {
  console.error("Falta el JSON de métricas: npm run guardian -- '<json>'");
  process.exit(1);
}

let json: unknown;
try {
  json = JSON.parse(crudo);
} catch {
  console.error("El argumento no es JSON válido.");
  process.exit(1);
}

try {
  const r = await procesarMetricas(json);
  console.log(`Guardián: instantánea #${r.instantaneaId} registrada.`);
  for (const a of r.acciones) {
    const nivel = a.nivel ? ` ${a.nivel}` : "";
    const correo = a.correo ? " [correo al admin]" : "";
    console.log(`  - ${a.metrica}: ${a.accion}${nivel}${correo}`);
  }
  const p = r.purga;
  if (p.metricas + p.eventos + p.correos + p.auditoria > 0) {
    console.log(
      `  purga: ${p.metricas} métricas, ${p.eventos} eventos, ` +
        `${p.correos} correos, ${p.auditoria} entradas de auditoría.`,
    );
  }
} catch (err) {
  console.error("Guardián: fallo al procesar las métricas.", err);
  process.exit(1);
}
