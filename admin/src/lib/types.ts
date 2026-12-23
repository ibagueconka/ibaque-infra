/** Tipos de las respuestas de la API (fechas como ISO string en JSON). */

export interface AdminInfo {
  id: number;
  email: string;
  nombre: string;
}

/** Estados posibles de una cuenta de usuario (autor o administrador). */
export type EstadoCuenta = "pendiente" | "activo" | "rechazado" | "suspendido";

/** Usuario devuelto por /api/auth/me y /api/auth/login. */
export interface Usuario {
  id: number;
  nombre: string;
  email: string;
  username: string | null;
  rol: "admin" | "autor";
  estado: EstadoCuenta;
  credencialesProvisionales: boolean;
  emailVerificado: boolean;
  /** Bio + foto + manifiesto + normas (y correo verificado) completados. */
  perfilCompleto: boolean;
}

/** Autor gestionado desde /api/admin/autores. */
export interface Autor extends Usuario {
  creadoEn: string;
  bio: string | null;
  tieneFoto: boolean;
  normasAceptadasEn: string | null;
  manifiestoVersion: string | null;
  manifiestoAceptadoEn: string | null;
}

/** Correo registrado en la bandeja de salida de /api/admin/emails. */
export interface Correo {
  id: number;
  destinatario: string;
  asunto: string;
  estado: "pendiente" | "enviado" | "error";
  creadoEn: string;
  enviadoEn: string | null;
}

/** Detalle de un correo, con el cuerpo HTML para copiarlo a mano. */
export interface CorreoDetalle extends Correo {
  cuerpoHtml: string;
}

export interface Subscriber {
  id: number;
  email: string;
  estado: "activo" | "baja";
  creadoEn: string;
}

export interface Contact {
  id: number;
  nombre: string;
  email: string;
  telefono: string | null;
  mensaje: string;
  origen: string;
  leido: boolean;
  creadoEn: string;
}

export interface Paginated<T> {
  total: number;
  items: T[];
}

export interface Comment {
  id: number;
  articleSlug: string;
  nombre: string;
  email: string;
  mensaje: string;
  estado: "aprobado" | "pendiente" | "rechazado";
  creadoEn: string;
}

export interface ArticleStat {
  articleSlug: string;
  visitas: number;
  lecturas: number;
  likes: number;
  valoracion: number;
  votos: number;
  actualizadoEn: string | null;
  comentarios: number;
}

/** Niveles de los eventos del guardián de cuota (página «Sistema»). */
export type NivelGuardian = "aviso" | "advertencia" | "critico";

/** Última instantánea registrada por deploy/guardian.sh. */
export interface InstantaneaGuardian {
  id: number;
  tomadoEn: string;
  datos: {
    discoPct: number;
    ramPct: number;
    cpuPct: number;
    respaldosMb: number;
    logsMb: number;
    bdMb: number;
    egressGb: number;
  };
}

export interface EventoGuardian {
  id: number;
  metrica: string;
  nivel: NivelGuardian;
  valor: number;
  umbral: number;
  mensaje: string;
  creadoEn: string;
  resueltoEn: string | null;
}

/** Respuesta de GET /api/admin/sistema. */
export interface EstadoSistema {
  ultima: InstantaneaGuardian | null;
  obsoleto: boolean;
  abiertos: EventoGuardian[];
  historial: EventoGuardian[];
  umbrales: { aviso: number; advertencia: number; critico: number };
  cuotas: { egressGb: number; respaldosMb: number };
}
