/**
 * Validación de la fotografía de autor sin decodificar la imagen: solo se
 * leen los bytes (números mágicos y dimensiones) y se eliminan los
 * metadatos EXIF/XMP antes de guardar. Sin dependencias externas.
 */

/** Límite de tamaño del fichero (2 MB). */
export const MAX_FOTO_BYTES = 2 * 1024 * 1024;

/** Dimensión mínima en cada eje. */
export const FOTO_MIN_PX = 400;

/** Códigos de error 400 que devuelve la API al rechazar una foto. */
export type CodigoFoto = "foto_tipo" | "foto_tamano" | "foto_dimensiones";

/** Rechazo de una foto con su código de error. */
export class FotoInvalida extends Error {
  readonly codigo: CodigoFoto;

  constructor(codigo: CodigoFoto) {
    super(codigo);
    this.name = "FotoInvalida";
    this.codigo = codigo;
  }
}

export interface FotoValidada {
  /** Bytes ya sin EXIF/XMP. */
  datos: Buffer;
  mime: string;
  ancho: number;
  alto: number;
}

type TipoFoto = "jpg" | "png" | "webp";

const MIMES: Record<TipoFoto, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

const FIRMA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Números mágicos: JPG (FF D8 FF), PNG (firma) y WebP (RIFF....WEBP). */
function detectarTipo(bruto: Buffer): TipoFoto | null {
  if (
    bruto.length >= 3 &&
    bruto[0] === 0xff &&
    bruto[1] === 0xd8 &&
    bruto[2] === 0xff
  ) {
    return "jpg";
  }
  if (bruto.length >= 8 && bruto.subarray(0, 8).equals(FIRMA_PNG)) {
    return "png";
  }
  if (
    bruto.length >= 12 &&
    bruto.toString("ascii", 0, 4) === "RIFF" &&
    bruto.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "webp";
  }
  return null;
}

/** Marcadores de frame (SOF): C0–CF salvo DHT (C4), JPG (C8) y DAC (CC). */
function esSof(marcador: number): boolean {
  return (
    marcador >= 0xc0 &&
    marcador <= 0xcf &&
    marcador !== 0xc4 &&
    marcador !== 0xc8 &&
    marcador !== 0xcc
  );
}

/**
 * JPEG: se recorren los segmentos conservando todos salvo APP1 (Exif/XMP),
 * que se descarta. Las dimensiones salen del SOF y el scan (tras SOS) se
 * copia tal cual.
 */
function limpiarJpg(bruto: Buffer): {
  datos: Buffer;
  ancho: number;
  alto: number;
} {
  const trozos: Buffer[] = [bruto.subarray(0, 2)]; // SOI
  let pos = 2;
  let ancho = 0;
  let alto = 0;
  let cerrado = false;

  while (pos + 1 < bruto.length) {
    if (bruto[pos] !== 0xff) break; // estructura rota
    const marcador = bruto[pos + 1]!;
    if (marcador === 0xff) {
      pos += 1; // relleno de 0xFF
      continue;
    }
    // SOI, RSTn y marcadores sin segmento: 2 bytes.
    if (
      marcador === 0xd8 ||
      marcador === 0x01 ||
      (marcador >= 0xd0 && marcador <= 0xd7)
    ) {
      pos += 2;
      continue;
    }
    if (marcador === 0xd9) {
      // EOI: se conserva el cierre.
      trozos.push(bruto.subarray(pos));
      cerrado = true;
      break;
    }
    if (pos + 4 > bruto.length) break;
    const largo = bruto.readUInt16BE(pos + 2);
    if (largo < 2 || pos + 2 + largo > bruto.length) break;
    if (marcador === 0xda) {
      // SOS: scan + EOI sin analizar (los metadatos van antes).
      trozos.push(bruto.subarray(pos));
      cerrado = true;
      break;
    }
    if (marcador !== 0xe1) {
      // APP1 (Exif/XMP) fuera; el resto de segmentos se conserva.
      const segmento = bruto.subarray(pos, pos + 2 + largo);
      if (esSof(marcador) && largo >= 8) {
        alto = segmento.readUInt16BE(5);
        ancho = segmento.readUInt16BE(7);
      }
      trozos.push(segmento);
    }
    pos += 2 + largo;
  }

  if (!cerrado || ancho === 0 || alto === 0) {
    throw new FotoInvalida("foto_tipo");
  }
  return { datos: Buffer.concat(trozos), ancho, alto };
}

/**
 * PNG: se recorren los chunks descartando «eXIf»; las dimensiones salen
 * del IHDR. Se exige el cierre IEND para descartar ficheros truncados.
 */
function limpiarPng(bruto: Buffer): {
  datos: Buffer;
  ancho: number;
  alto: number;
} {
  const trozos: Buffer[] = [bruto.subarray(0, 8)]; // firma
  let pos = 8;
  let ancho = 0;
  let alto = 0;
  let cerrado = false;

  while (pos + 8 <= bruto.length) {
    const largo = bruto.readUInt32BE(pos);
    const tipo = bruto.toString("ascii", pos + 4, pos + 8);
    const fin = pos + 12 + largo;
    if (fin > bruto.length) break; // truncado
    if (tipo === "IHDR" && largo >= 8) {
      ancho = bruto.readUInt32BE(pos + 8);
      alto = bruto.readUInt32BE(pos + 12);
    }
    if (tipo !== "eXIf") trozos.push(bruto.subarray(pos, fin));
    pos = fin;
    if (tipo === "IEND") {
      cerrado = true;
      break;
    }
  }

  if (!cerrado || ancho === 0 || alto === 0) {
    throw new FotoInvalida("foto_tipo");
  }
  return { datos: Buffer.concat(trozos), ancho, alto };
}

/**
 * WebP: se recorren los chunks RIFF descartando «EXIF» y «XMP », se
 * reajusta el tamaño de «RIFF» y, si existe «VP8X», se apagan sus bits de
 * EXIF (0x08) y XMP (0x04). Las dimensiones salen del canvas de VP8X o,
 * en su defecto, de VP8/VP8L.
 */
function limpiarWebp(bruto: Buffer): {
  datos: Buffer;
  ancho: number;
  alto: number;
} {
  const trozos: Buffer[] = [bruto.subarray(0, 12)]; // cabecera RIFF....WEBP
  let pos = 12;
  let ancho = 0;
  let alto = 0;

  while (pos + 8 <= bruto.length) {
    const tipo = bruto.toString("ascii", pos, pos + 4);
    const largo = bruto.readUInt32LE(pos + 4);
    const finDatos = pos + 8 + largo;
    if (finDatos > bruto.length) break; // truncado
    // Relleno a par: obligatorio entre chunks, tolerado ausente al final.
    const fin =
      finDatos + (largo % 2) <= bruto.length ? finDatos + (largo % 2) : finDatos;
    const datos = bruto.subarray(pos + 8, finDatos);

    // «EXIF» y «XMP » son metadatos: se descartan (los bits del VP8X se
    // apagan al copiar su chunk, vaya donde vaya).
    const esMetadatos = tipo === "EXIF" || tipo === "XMP ";

    if (tipo === "VP8X" && largo >= 10) {
      if (ancho === 0) {
        ancho = datos.readUIntLE(4, 3) + 1;
        alto = datos.readUIntLE(7, 3) + 1;
      }
      // Copia con los bits de EXIF y XMP apagados.
      const trozo = Buffer.from(bruto.subarray(pos, fin));
      trozo[8] = trozo[8]! & 0xf3;
      trozos.push(trozo);
    } else if (!esMetadatos) {
      if (ancho === 0) {
        if (tipo === "VP8 " && largo >= 10) {
          // Sync code 9D 01 2A + ancho/alto de 14 bits.
          if (datos[3] === 0x9d && datos[4] === 0x01 && datos[5] === 0x2a) {
            ancho = datos.readUInt16LE(6) & 0x3fff;
            alto = datos.readUInt16LE(8) & 0x3fff;
          }
        } else if (tipo === "VP8L" && largo >= 5 && datos[0] === 0x2f) {
          // Tras el 0x2F: ancho-1 y alto-1 de 14 bits cada uno.
          const bits = datos.readUInt32LE(1);
          ancho = (bits & 0x3fff) + 1;
          alto = ((bits >>> 14) & 0x3fff) + 1;
        }
      }
      trozos.push(bruto.subarray(pos, fin));
    }
    pos = fin;
  }

  if (pos !== bruto.length || ancho === 0 || alto === 0) {
    throw new FotoInvalida("foto_tipo");
  }
  const datos = Buffer.concat(trozos);
  datos.writeUInt32LE(datos.length - 8, 4); // tamaño de RIFF
  return { datos, ancho, alto };
}

/**
 * Valida una foto de autor: tipo admitido (JPG/PNG/WebP), ≤2 MB,
 * ≥400×400 en ambos ejes, y devuelve los bytes ya sin EXIF/XMP.
 * Lanza `FotoInvalida` con el código de error correspondiente.
 */
export function procesarFoto(bruto: Buffer): FotoValidada {
  const tipo = detectarTipo(bruto);
  if (!tipo) throw new FotoInvalida("foto_tipo");
  if (bruto.length > MAX_FOTO_BYTES) throw new FotoInvalida("foto_tamano");

  const limpio =
    tipo === "jpg"
      ? limpiarJpg(bruto)
      : tipo === "png"
        ? limpiarPng(bruto)
        : limpiarWebp(bruto);

  if (limpio.ancho < FOTO_MIN_PX || limpio.alto < FOTO_MIN_PX) {
    throw new FotoInvalida("foto_dimensiones");
  }
  return { ...limpio, mime: MIMES[tipo] };
}

/**
 * Igual que `procesarFoto` pero para las rutas: devuelve el código de
 * error 400 en lugar de lanzar la excepción.
 */
export function comprobarFoto(
  bruto: Buffer,
): { ok: true; foto: FotoValidada } | { ok: false; error: CodigoFoto } {
  try {
    return { ok: true, foto: procesarFoto(bruto) };
  } catch (err) {
    if (err instanceof FotoInvalida) return { ok: false, error: err.codigo };
    throw err;
  }
}
