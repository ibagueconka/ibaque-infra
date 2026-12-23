/** Fecha legible en el idioma/localidad del servidor. */
export function fmtFecha(iso: string): string {
  return new Date(iso).toLocaleString("es", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
