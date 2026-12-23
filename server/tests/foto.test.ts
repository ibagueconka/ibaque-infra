import { describe, expect, it } from "vitest";
import {
  FotoInvalida,
  MAX_FOTO_BYTES,
  procesarFoto,
} from "../src/lib/foto.js";
import { jpgPrueba, pngPrueba, webpPrueba } from "./helpers.js";

/** Ejecuta el validador y devuelve el código de error con el que rechazó. */
function rechazo(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    if (err instanceof FotoInvalida) return err.codigo;
    throw err;
  }
  throw new Error("la foto no fue rechazada");
}

describe("validador de fotografías (sin decodificar)", () => {
  it("JPG con APP1 de Exif: dims correctas y APP1 eliminada del buffer", () => {
    const original = jpgPrueba(800, 600, true);
    expect(original.includes(Buffer.from("Exif", "ascii"))).toBe(true);

    const validada = procesarFoto(original);
    expect(validada).toMatchObject({
      ancho: 800,
      alto: 600,
      mime: "image/jpeg",
    });
    expect(validada.datos.includes(Buffer.from("Exif", "ascii"))).toBe(false);
    expect(validada.datos.length).toBeLessThan(original.length);
    // Conserva SOI al principio y EOI al final.
    expect(validada.datos.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    expect(validada.datos.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
  });

  it("JPG con dims <400 en un eje → foto_dimensiones", () => {
    expect(rechazo(() => procesarFoto(jpgPrueba(300, 300)))).toBe(
      "foto_dimensiones",
    );
    expect(rechazo(() => procesarFoto(jpgPrueba(800, 300)))).toBe(
      "foto_dimensiones",
    );
    expect(rechazo(() => procesarFoto(jpgPrueba(399, 600)))).toBe(
      "foto_dimensiones",
    );
  });

  it("PNG IHDR 500×500 válido y con el eXIf eliminado", () => {
    const original = pngPrueba(500, 500, true);
    expect(original.includes(Buffer.from("eXIf", "ascii"))).toBe(true);

    const validada = procesarFoto(original);
    expect(validada).toMatchObject({
      ancho: 500,
      alto: 500,
      mime: "image/png",
    });
    expect(validada.datos.includes(Buffer.from("eXIf", "ascii"))).toBe(false);
    // Se pierden los 16 bytes del chunk más sus 12 de cabecera y CRC.
    expect(validada.datos.length).toBe(original.length - 28);
    expect(validada.datos.subarray(1, 4)).toEqual(Buffer.from("PNG", "ascii"));
  });

  it("PNG 300×300 → foto_dimensiones", () => {
    expect(rechazo(() => procesarFoto(pngPrueba(300, 300)))).toBe(
      "foto_dimensiones",
    );
  });

  it("WebP VP8X con chunk EXIF: dims correctas y EXIF fuera", () => {
    const original = webpPrueba(640, 480, true);
    expect(original.includes(Buffer.from("EXIF", "ascii"))).toBe(true);

    const validada = procesarFoto(original);
    expect(validada).toMatchObject({
      ancho: 640,
      alto: 480,
      mime: "image/webp",
    });
    expect(validada.datos.includes(Buffer.from("EXIF", "ascii"))).toBe(false);
    expect(validada.datos.includes(Buffer.from("XMP ", "ascii"))).toBe(false);
    // El bit EXIF (0x08) del VP8X queda apagado (datos en el offset 12+8).
    expect(validada.datos[20]! & 0x08).toBe(0);
    // Y el tamaño del contenedor RIFF se reajusta.
    expect(validada.datos.readUInt32LE(4)).toBe(validada.datos.length - 8);
  });

  it("GIF o texto plano → foto_tipo", () => {
    expect(rechazo(() => procesarFoto(Buffer.from("GIF89a;base64"))))
      .toBe("foto_tipo");
    expect(
      rechazo(() => procesarFoto(Buffer.from("esto no es una imagen"))),
    ).toBe("foto_tipo");
  });

  it("buffer por encima de 2 MB → foto_tamano", () => {
    const grande = Buffer.concat([
      jpgPrueba(800, 600, false),
      Buffer.alloc(MAX_FOTO_BYTES),
    ]);
    expect(grande.length).toBeGreaterThan(MAX_FOTO_BYTES);
    expect(rechazo(() => procesarFoto(grande))).toBe("foto_tamano");
  });
});
