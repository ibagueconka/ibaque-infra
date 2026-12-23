import { describe, expect, it } from "vitest";
import { toCsv } from "../src/lib/csv.js";

describe("toCsv", () => {
  it("genera cabecera y filas con final de línea LF", () => {
    const csv = toCsv(
      ["email", "estado"],
      [
        ["a@example.com", "activo"],
        ["b@example.com", "baja"],
      ],
    );
    expect(csv).toBe(
      "email,estado\na@example.com,activo\nb@example.com,baja\n",
    );
  });

  it("escapa comas, comillas y saltos de línea", () => {
    const csv = toCsv(["nota"], [['dice "hola", adios\ny sigue']]);
    expect(csv).toBe('nota\n"dice ""hola"", adios\ny sigue"\n');
  });

  it("representa null y undefined como campo vacío", () => {
    const csv = toCsv(["a", "b"], [[null, undefined]]);
    expect(csv).toBe("a,b\n,\n");
  });
});
