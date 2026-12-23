/**
 * trustProxy (Fase 4): con TRUST_PROXY=true Fastify confía en el proxy que
 * corre en loopback (Caddy en el mismo host, Fase 5) y toma la IP real del
 * cliente del X-Forwarded-For que él añade. Así el límite de tasa y los logs
 * usan la IP verdadera y no la del proxy; el resto de orígenes sigue sin
 * poder falsear la cabecera (solo se considera el salto de confianza).
 */
export function trustProxySetting(): boolean | string {
  const raw = (process.env.TRUST_PROXY ?? "").toLowerCase().trim();
  return raw === "true" || raw === "1" ? "loopback" : false;
}
