ALTER TABLE "admins" ADD COLUMN "bio" text;--> statement-breakpoint
ALTER TABLE "admins" ADD COLUMN "foto" "bytea";--> statement-breakpoint
ALTER TABLE "admins" ADD COLUMN "fotoMime" varchar(50);--> statement-breakpoint
ALTER TABLE "admins" ADD COLUMN "normasAceptadasEn" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "admins" ADD COLUMN "manifiestoVersion" text;--> statement-breakpoint
ALTER TABLE "admins" ADD COLUMN "manifiestoAceptadoEn" timestamp with time zone;