CREATE TABLE "email_tokens" (
	"id" serial PRIMARY KEY NOT NULL,
	"adminId" integer NOT NULL,
	"tipo" text DEFAULT 'verificacion' NOT NULL,
	"tokenHash" text NOT NULL,
	"expiraEn" timestamp with time zone NOT NULL,
	"usoEn" timestamp with time zone,
	"creadoEn" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "emails" (
	"id" serial PRIMARY KEY NOT NULL,
	"destinatario" text NOT NULL,
	"asunto" text NOT NULL,
	"cuerpoHtml" text NOT NULL,
	"estado" text DEFAULT 'pendiente' NOT NULL,
	"error" text,
	"enviadoEn" timestamp with time zone,
	"creadoEn" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "emails_estado_chk" CHECK ("emails"."estado" in ('pendiente', 'enviado', 'error'))
);
--> statement-breakpoint
ALTER TABLE "admins" ADD COLUMN "rol" text DEFAULT 'autor' NOT NULL;--> statement-breakpoint
ALTER TABLE "admins" ADD COLUMN "username" text;--> statement-breakpoint
ALTER TABLE "admins" ADD COLUMN "credencialesProvisionales" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "admins" ADD COLUMN "estado" text DEFAULT 'activo' NOT NULL;--> statement-breakpoint
ALTER TABLE "admins" ADD COLUMN "emailVerificado" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "email_tokens" ADD CONSTRAINT "email_tokens_adminId_admins_id_fk" FOREIGN KEY ("adminId") REFERENCES "public"."admins"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "email_tokens_token_key" ON "email_tokens" USING btree ("tokenHash");--> statement-breakpoint
CREATE INDEX "email_tokens_admin_idx" ON "email_tokens" USING btree ("adminId");--> statement-breakpoint
CREATE INDEX "emails_creado_en_idx" ON "emails" USING btree ("creadoEn");--> statement-breakpoint
CREATE UNIQUE INDEX "admins_username_key" ON "admins" USING btree ("username");--> statement-breakpoint
ALTER TABLE "admins" ADD CONSTRAINT "admins_rol_chk" CHECK ("admins"."rol" in ('admin', 'autor'));--> statement-breakpoint
ALTER TABLE "admins" ADD CONSTRAINT "admins_estado_chk" CHECK ("admins"."estado" in ('activo', 'pendiente', 'rechazado'));--> statement-breakpoint
-- Backfill: las cuentas preexistentes son administradores con la cuenta
-- verificada y sin credenciales provisionales.
UPDATE "admins" SET "rol" = 'admin', "estado" = 'activo', "credencialesProvisionales" = false, "emailVerificado" = true;