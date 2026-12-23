import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Columna «bytea» (drizzle pg-core no la trae): la fotografía del autor se
 * guarda como buffer ya sin metadatos EXIF.
 */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

/** Ajustes de la aplicación (banderas, identificadores de servicios, etc.). */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** Administradores del panel (contraseñas con argon2id). */
export const admins = pgTable(
  "admins",
  {
    id: serial("id").primaryKey(),
    email: varchar("email", { length: 255 }).notNull(),
    passwordHash: text("password_hash").notNull(),
    nombre: varchar("nombre", { length: 120 }).notNull(),
    // «admin» gestiona el panel completo; «autor» solo consume la API como
    // cuenta aprobada. Obligatorio en toda alta nueva (nullable solo en filas
    // antiguas, que el backfill de la migración rellena).
    rol: text("rol").notNull().default("autor"),
    username: text("username"),
    credencialesProvisionales: boolean("credencialesProvisionales")
      .notNull()
      .default(false),
    estado: text("estado").notNull().default("activo"),
    emailVerificado: boolean("emailVerificado").notNull().default(false),
    // Perfil público del autor (Fase 4.8): biografía, fotografía sin EXIF y
    // aceptaciones del manifiesto y de las normas de publicación.
    bio: text("bio"),
    foto: bytea("foto"),
    fotoMime: varchar("fotoMime", { length: 50 }),
    normasAceptadasEn: timestamp("normasAceptadasEn", { withTimezone: true }),
    manifiestoVersion: text("manifiestoVersion"),
    manifiestoAceptadoEn: timestamp("manifiestoAceptadoEn", {
      withTimezone: true,
    }),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("admins_email_key").on(t.email),
    uniqueIndex("admins_username_key").on(t.username),
    check("admins_rol_chk", sql`${t.rol} in ('admin', 'autor')`),
    check(
      "admins_estado_chk",
      sql`${t.estado} in ('activo', 'pendiente', 'rechazado')`,
    ),
  ],
);

/**
 * Tokens de correo (verificación de cuenta); solo se guarda el hash sha256
 * del token crudo, con validez de 24 h y un solo uso.
 */
export const emailTokens = pgTable(
  "email_tokens",
  {
    id: serial("id").primaryKey(),
    adminId: integer("adminId")
      .notNull()
      .references(() => admins.id, { onDelete: "cascade" }),
    tipo: text("tipo").notNull().default("verificacion"),
    tokenHash: text("tokenHash").notNull(),
    expiraEn: timestamp("expiraEn", { withTimezone: true }).notNull(),
    usoEn: timestamp("usoEn", { withTimezone: true }),
    creadoEn: timestamp("creadoEn", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("email_tokens_token_key").on(t.tokenHash),
    index("email_tokens_admin_idx").on(t.adminId),
  ],
);

/**
 * Bandeja de salida de correos (outbox): toda comunicación queda registrada
 * aunque no haya SMTP configurado; un admin puede reenviarla a mano.
 */
export const emails = pgTable(
  "emails",
  {
    id: serial("id").primaryKey(),
    destinatario: text("destinatario").notNull(),
    asunto: text("asunto").notNull(),
    cuerpoHtml: text("cuerpoHtml").notNull(),
    estado: text("estado").notNull().default("pendiente"),
    error: text("error"),
    enviadoEn: timestamp("enviadoEn", { withTimezone: true }),
    creadoEn: timestamp("creadoEn", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check(
      "emails_estado_chk",
      sql`${t.estado} in ('pendiente', 'enviado', 'error')`,
    ),
    index("emails_creado_en_idx").on(t.creadoEn),
  ],
);

/** Sesiones de administrador; solo se guarda el hash del token (revocable). */
export const sessions = pgTable(
  "sessions",
  {
    id: serial("id").primaryKey(),
    tokenHash: text("token_hash").notNull(),
    adminId: integer("admin_id")
      .notNull()
      .references(() => admins.id, { onDelete: "cascade" }),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiraEn: timestamp("expira_en", { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex("sessions_token_key").on(t.tokenHash),
    index("sessions_admin_idx").on(t.adminId),
  ],
);

/** Suscriptores del boletín. */
export const subscribers = pgTable(
  "subscribers",
  {
    id: serial("id").primaryKey(),
    email: varchar("email", { length: 255 }).notNull(),
    estado: varchar("estado", { length: 10 }).notNull().default("activo"),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
    // Token del enlace «Darte de baja» del boletín (Fase 4.9): 32 hex sin
    // ordenar, generado en el primer envío si no existía; null hasta entonces.
    tokenBaja: varchar("token_baja", { length: 64 }),
  },
  (t) => [
    uniqueIndex("subscribers_email_key").on(t.email),
    uniqueIndex("subscribers_token_baja_key").on(t.tokenBaja),
    check("subscribers_estado_chk", sql`${t.estado} in ('activo', 'baja')`),
  ],
);

/** Mensajes del formulario de contacto (blog e institucional). */
export const contacts = pgTable(
  "contacts",
  {
    id: serial("id").primaryKey(),
    nombre: varchar("nombre", { length: 120 }).notNull(),
    email: varchar("email", { length: 255 }).notNull(),
    telefono: varchar("telefono", { length: 50 }),
    mensaje: text("mensaje").notNull(),
    origen: varchar("origen", { length: 50 }).notNull().default("blog"),
    leido: boolean("leido").notNull().default(false),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("contacts_creado_en_idx").on(t.creadoEn)],
);

/** Trazabilidad de acciones administrativas. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: serial("id").primaryKey(),
    adminId: integer("admin_id").references(() => admins.id, {
      onDelete: "set null",
    }),
    accion: varchar("accion", { length: 80 }).notNull(),
    detalle: jsonb("detalle").notNull().default(sql`'{}'`),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("audit_admin_idx").on(t.adminId),
    index("audit_creado_en_idx").on(t.creadoEn),
  ],
);

/** Comentarios de lectores por artículo del blog (Fase 4.5). */
export const comments = pgTable(
  "comments",
  {
    id: serial("id").primaryKey(),
    articleSlug: varchar("article_slug", { length: 200 }).notNull(),
    nombre: varchar("nombre", { length: 120 }).notNull(),
    email: varchar("email", { length: 255 }).notNull(),
    mensaje: text("mensaje").notNull(),
    // Por defecto «pendiente» (a prueba de fallos); la ruta pública lo fija
    // según el modo de moderación configurado (directa → aprobado).
    estado: varchar("estado", { length: 12 }).notNull().default("pendiente"),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("comments_slug_idx").on(t.articleSlug),
    check(
      "comments_estado_chk",
      sql`${t.estado} in ('aprobado', 'pendiente', 'rechazado')`,
    ),
  ],
);

/**
 * Métricas agregadas por artículo del blog: visitas, lecturas, likes y
 * valoraciones en estrellas. Las estrellas se guardan como suma y número
 * de votos (no identificativos): el promedio se calcula al leer.
 */
export const articleStats = pgTable("article_stats", {
  articleSlug: varchar("article_slug", { length: 200 }).primaryKey(),
  visitas: integer("visitas").notNull().default(0),
  lecturas: integer("lecturas").notNull().default(0),
  likes: integer("likes").notNull().default(0),
  estrellasSuma: integer("estrellas_suma").notNull().default(0),
  estrellasVotos: integer("estrellas_votos").notNull().default(0),
  actualizadoEn: timestamp("actualizado_en", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * Instantáneas del guardián de cuota (Fase 5): métricas del servidor tomadas
 * cada hora por `deploy/guardian.sh` (disco, RAM, CPU, respaldos, logs,
 * tamaño de la BD y tráfico saliente del mes). Solo datos numéricos planos.
 */
export const systemMetrics = pgTable(
  "system_metrics",
  {
    id: serial("id").primaryKey(),
    tomadoEn: timestamp("tomado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
    datos: jsonb("datos").notNull(),
  },
  (t) => [index("system_metrics_tomado_en_idx").on(t.tomadoEn)],
);

/**
 * Eventos del guardián: un solo evento abierto por métrica (`resueltoEn`
 * nulo). El nivel se actualiza en el sitio al escalar o degradar, y se
 * cierra con holgura (5 puntos por debajo del umbral) para no repetir el
 * mismo aviso en cada fluctuación. Los niveles generan correo al admin solo
 * al abrirse o escalar a «advertencia»/«critico».
 */
export const guardianEvents = pgTable(
  "guardian_events",
  {
    id: serial("id").primaryKey(),
    metrica: varchar("metrica", { length: 40 }).notNull(),
    nivel: text("nivel").notNull(),
    valor: integer("valor").notNull(),
    umbral: integer("umbral").notNull(),
    mensaje: text("mensaje").notNull(),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
    resueltoEn: timestamp("resuelto_en", { withTimezone: true }),
  },
  (t) => [
    index("guardian_events_metrica_idx").on(t.metrica),
    index("guardian_events_creado_en_idx").on(t.creadoEn),
    check(
      "guardian_events_nivel_chk",
      sql`${t.nivel} in ('aviso', 'advertencia', 'critico')`,
    ),
  ],
);

/**
 * Boletines ya procesados por el envío automático (Fase 4.9): una fila por
 * artículo del blog considerado. La primera ejecución sienta base con todos
 * los artículos existentes sin enviar nada; a partir de ahí, cada artículo
 * nuevo que aparece en `search-index.json` genera un envío a los
 * suscriptores activos y queda registrado aquí (clave única: no se reenvía).
 */
export const newsletterIssues = pgTable("newsletter_issues", {
  slug: varchar("slug", { length: 200 }).primaryKey(),
  titulo: varchar("titulo", { length: 300 }).notNull(),
  publicadoEn: timestamp("publicado_en", { withTimezone: true }).notNull(),
  // Suscriptores activos en el momento del envío (0 en la base inicial).
  destinatarios: integer("destinatarios").notNull().default(0),
  enviadoEn: timestamp("enviado_en", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type Admin = typeof admins.$inferSelect;
export type EmailToken = typeof emailTokens.$inferSelect;
export type Email = typeof emails.$inferSelect;
export type Subscriber = typeof subscribers.$inferSelect;
export type Contact = typeof contacts.$inferSelect;
export type AuditEntry = typeof auditLog.$inferSelect;
export type SystemMetric = typeof systemMetrics.$inferSelect;
export type GuardianEvent = typeof guardianEvents.$inferSelect;
export type NewsletterIssue = typeof newsletterIssues.$inferSelect;
