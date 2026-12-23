const isTest = process.env.NODE_ENV === "test";

/**
 * Límite de tasa por ruta. En pruebas se amplía para que los tests
 * no disparen 429.
 */
export function limiter(max: number) {
  return {
    config: {
      rateLimit: {
        max: isTest ? 1000 : max,
        timeWindow: "1 minute",
      },
    },
  };
}

/** Máximo global de peticiones por minuto (por IP). */
export const globalRateMax = isTest ? 10000 : 300;
