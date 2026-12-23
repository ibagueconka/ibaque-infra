import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "../src/db/index.js";
import { emails } from "../src/db/schema.js";
import {
  reintentarCorreos,
  seleccionarReintentables,
} from "../src/services/mailer.js";
import { uniqueEmail } from "./helpers.js";

const HORA = 60 * 60 * 1000;

/** Inserta una fila de la bandeja con la edad indicada. */
async function insertarCorreo(estado: string, edadMs: number) {
  const filas = await db
    .insert(emails)
    .values({
      destinatario: uniqueEmail("reintento"),
      asunto: "Prueba de reintento",
      cuerpoHtml: "<p>Prueba de reintento automático</p>",
      estado,
      creadoEn: new Date(Date.now() - edadMs),
    })
    .returning({ id: emails.id });
  return filas[0]!.id;
}

describe("reintento automático de la bandeja de salida", () => {
  it("sin SMTP_HOST no hace nada y las filas quedan intactas", async () => {
    const id = await insertarCorreo("pendiente", 2 * HORA);

    const resultado = await reintentarCorreos();
    expect(resultado).toEqual({ revisados: 0, enviados: 0, fallos: 0 });

    const [fila] = await db.select().from(emails).where(eq(emails.id, id));
    expect(fila!.estado).toBe("pendiente");
    expect(fila!.error).toBeNull();
    expect(fila!.enviadoEn).toBeNull();
  });

  it("selecciona solo «pendiente»/«error» dentro de la ventana 10 min–24 h", async () => {
    const elegible = await insertarCorreo("pendiente", 2 * HORA);
    const fallido = await insertarCorreo("error", 3 * HORA);
    const reciente = await insertarCorreo("pendiente", 5 * 60 * 1000);
    const caducado = await insertarCorreo("pendiente", 30 * HORA);
    const yaEnviado = await insertarCorreo("enviado", 2 * HORA);

    const ids = (await seleccionarReintentables(500)).map((f) => f.id);

    expect(ids).toContain(elegible);
    expect(ids).toContain(fallido);
    expect(ids).not.toContain(reciente);
    expect(ids).not.toContain(caducado);
    expect(ids).not.toContain(yaEnviado);
  });
});
