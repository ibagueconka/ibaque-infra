import { randomUUID } from "node:crypto";
import { crc32 } from "node:zlib";
import type { buildApp } from "../src/app.js";
import { createAdmin } from "../src/services/admins.js";

type App = Awaited<ReturnType<typeof buildApp>>;

export const TEST_PASSWORD = "Clave#Test123";

export function uniqueEmail(prefix = "test"): string {
  return `${prefix}-${randomUUID().slice(0, 8)}@example.com`;
}

/** Username único (3–30, [a-z0-9-]) para poder iniciar sesión con él. */
export function uniqueUsername(prefix = "admin"): string {
  const limpio =
    prefix
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "admin";
  return `${limpio}-${randomUUID().slice(0, 8)}`.slice(0, 30);
}

/** Biografía válida (100–500 caracteres tras el trim) para las pruebas. */
export const BIO_PRUEBA =
  "Biografía de prueba del autor, con la extensión mínima de cien caracteres " +
  "para superar la validación del servidor sin sobrar ni faltar nada por aquí.";

export async function createTestAdmin(prefix = "admin") {
  const email = uniqueEmail(prefix);
  const admin = await createAdmin(email, "Admin de prueba", TEST_PASSWORD, {
    username: uniqueUsername(prefix),
    rol: "admin",
    estado: "activo",
    emailVerificado: true,
    credencialesProvisionales: false,
  });
  return { admin, password: TEST_PASSWORD };
}

export function sessionCookieFrom(res: {
  cookies: Array<{ name: string; value: string }>;
}): string {
  const cookie = res.cookies.find((c) => c.name === "ibaque_session");
  if (!cookie) throw new Error("No se recibió la cookie de sesión");
  return cookie.value;
}

/** Login directo que devuelve el valor de la cookie de sesión. */
export async function login(
  app: App,
  identificador: string,
  password: string,
): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { identificador, password },
  });
  if (res.statusCode !== 200) {
    throw new Error(`login falló: ${res.statusCode} ${res.body}`);
  }
  return sessionCookieFrom(res);
}

// --- Multipart a mano (para app.inject) -----------------------------------

export interface ParteMultipart {
  name: string;
  value?: string;
  file?: { filename: string; contentType: string; data: Buffer };
}

/** Construye un `multipart/form-data` con boundary propio. */
export function multipart(
  partes: ParteMultipart[],
): { payload: Buffer; headers: Record<string, string> } {
  const boundary = `----ibaque-${randomUUID()}`;
  const trozos: Buffer[] = [];

  for (const parte of partes) {
    trozos.push(Buffer.from(`--${boundary}\r\n`, "ascii"));
    if (parte.file) {
      trozos.push(
        Buffer.from(
          `Content-Disposition: form-data; name="${parte.name}"; ` +
            `filename="${parte.file.filename}"\r\n` +
            `Content-Type: ${parte.file.contentType}\r\n\r\n`,
          "ascii",
        ),
      );
      trozos.push(parte.file.data);
    } else {
      trozos.push(
        Buffer.from(
          `Content-Disposition: form-data; name="${parte.name}"\r\n\r\n`,
          "ascii",
        ),
      );
      trozos.push(Buffer.from(parte.value ?? "", "utf8"));
    }
    trozos.push(Buffer.from("\r\n", "ascii"));
  }
  trozos.push(Buffer.from(`--${boundary}--\r\n`, "ascii"));

  return {
    payload: Buffer.concat(trozos),
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
  };
}

// --- Imágenes de prueba ----------------------------------------------------

function u16be(valor: number): Buffer {
  const b = Buffer.alloc(2);
  b.writeUInt16BE(valor);
  return b;
}

/** Segmento JPEG: marcador + longitud BE (que incluye sus propios 2 bytes). */
function segmentoJpg(marcador: number, payload: Buffer): Buffer {
  const cabecera = Buffer.alloc(4);
  cabecera[0] = 0xff;
  cabecera[1] = marcador;
  cabecera.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([cabecera, payload]);
}

/**
 * JPEG mínimo para pruebas: SOI + APP0 (JFIF) + APP1 (Exif, opcional) +
 * SOF0 con las dimensiones + SOS + scan + EOI.
 */
export function jpgPrueba(ancho: number, alto: number, conExif = true): Buffer {
  const app0 = segmentoJpg(
    0xe0,
    Buffer.concat([
      Buffer.from("JFIF\0", "ascii"),
      Buffer.from([1, 1, 0, 0, 1, 0, 1, 0, 0]),
    ]),
  );
  const app1 = segmentoJpg(
    0xe1,
    Buffer.concat([Buffer.from("Exif\0\0", "ascii"), Buffer.alloc(32)]),
  );
  const sof0 = segmentoJpg(
    0xc0,
    Buffer.concat([
      Buffer.from([8]), // precisión de color
      u16be(alto),
      u16be(ancho),
      Buffer.from([1, 1, 0x11, 0]), // un componente, sin subsampling
    ]),
  );
  const sos = segmentoJpg(0xda, Buffer.from([1, 1, 0, 0, 63, 0]));

  return Buffer.concat([
    Buffer.from([0xff, 0xd8]), // SOI
    app0,
    ...(conExif ? [app1] : []),
    sof0,
    sos,
    Buffer.from([0x12, 0x34, 0x56]), // scan de mentira
    Buffer.from([0xff, 0xd9]), // EOI
  ]);
}

/** Chunk PNG con su CRC32. */
function chunkPng(tipo: string, datos: Buffer): Buffer {
  const cabecera = Buffer.alloc(8);
  cabecera.writeUInt32BE(datos.length, 0);
  cabecera.write(tipo, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(
    crc32(Buffer.concat([cabecera.subarray(4), datos])) >>> 0,
    0,
  );
  return Buffer.concat([cabecera, datos, crc]);
}

/**
 * PNG mínimo para pruebas: firma + IHDR (+ eXIf opcional) + IDAT + IEND.
 */
export function pngPrueba(
  ancho: number,
  alto: number,
  conExif = false,
): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(ancho, 0);
  ihdr.writeUInt32BE(alto, 4);
  ihdr[8] = 8; // profundidad de color
  ihdr[9] = 6; // RGBA
  const partes = [
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunkPng("IHDR", ihdr),
  ];
  if (conExif) partes.push(chunkPng("eXIf", Buffer.alloc(16)));
  partes.push(chunkPng("IDAT", Buffer.alloc(8)), chunkPng("IEND", Buffer.alloc(0)));
  return Buffer.concat(partes);
}

/** Chunk RIFF (WebP) con relleno a par. */
function chunkWebp(tipo: string, datos: Buffer): Buffer {
  const cabecera = Buffer.alloc(8);
  cabecera.write(tipo, 0, "ascii");
  cabecera.writeUInt32LE(datos.length, 4);
  const relleno = datos.length % 2;
  return Buffer.concat([cabecera, datos, Buffer.alloc(relleno)]);
}

/**
 * WebP mínimo para pruebas: cabecera RIFF + VP8X (con las dimensiones del
 * canvas y el bit EXIF si procede) + VP8 de mentira (+ EXIF/XMP opcionales).
 */
export function webpPrueba(
  ancho: number,
  alto: number,
  conExif = true,
): Buffer {
  const vp8x = Buffer.alloc(10);
  vp8x[0] = conExif ? 0x08 : 0x00; // bit EXIF (el de XMP es 0x04)
  vp8x.writeUIntLE(ancho - 1, 4, 3);
  vp8x.writeUIntLE(alto - 1, 7, 3);

  const cuerpo = Buffer.concat([
    chunkWebp("VP8X", vp8x),
    chunkWebp("VP8 ", Buffer.alloc(16)),
    ...(conExif
      ? [chunkWebp("EXIF", Buffer.alloc(20)), chunkWebp("XMP ", Buffer.alloc(8))]
      : []),
  ]);
  const cabecera = Buffer.alloc(12);
  cabecera.write("RIFF", 0, "ascii");
  cabecera.writeUInt32LE(cuerpo.length, 4);
  cabecera.write("WEBP", 8, "ascii");
  return Buffer.concat([cabecera, cuerpo]);
}
