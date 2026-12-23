CREATE TABLE "guardian_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"metrica" varchar(40) NOT NULL,
	"nivel" text NOT NULL,
	"valor" integer NOT NULL,
	"umbral" integer NOT NULL,
	"mensaje" text NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"resuelto_en" timestamp with time zone,
	CONSTRAINT "guardian_events_nivel_chk" CHECK ("guardian_events"."nivel" in ('aviso', 'advertencia', 'critico'))
);
--> statement-breakpoint
CREATE TABLE "system_metrics" (
	"id" serial PRIMARY KEY NOT NULL,
	"tomado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"datos" jsonb NOT NULL
);
--> statement-breakpoint
CREATE INDEX "guardian_events_metrica_idx" ON "guardian_events" USING btree ("metrica");--> statement-breakpoint
CREATE INDEX "guardian_events_creado_en_idx" ON "guardian_events" USING btree ("creado_en");--> statement-breakpoint
CREATE INDEX "system_metrics_tomado_en_idx" ON "system_metrics" USING btree ("tomado_en");