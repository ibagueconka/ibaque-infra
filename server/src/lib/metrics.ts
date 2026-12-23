/**
 * Promedio de estrellas redondeado a 2 decimales (0 si aún no hay votos).
 * Compartido por la API pública de artículos y el panel administrativo.
 */
export function promedioEstrellas(suma: number, votos: number): number {
  if (votos <= 0) return 0;
  return Math.round((suma / votos) * 100) / 100;
}
