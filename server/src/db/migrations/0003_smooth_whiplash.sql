CREATE TABLE "article_stats" (
	"article_slug" varchar(200) PRIMARY KEY NOT NULL,
	"visitas" integer DEFAULT 0 NOT NULL,
	"lecturas" integer DEFAULT 0 NOT NULL,
	"likes" integer DEFAULT 0 NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "comments" (
	"id" serial PRIMARY KEY NOT NULL,
	"article_slug" varchar(200) NOT NULL,
	"nombre" varchar(120) NOT NULL,
	"email" varchar(255) NOT NULL,
	"mensaje" text NOT NULL,
	"estado" varchar(12) DEFAULT 'pendiente' NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "comments_estado_chk" CHECK ("comments"."estado" in ('aprobado', 'pendiente', 'rechazado'))
);
--> statement-breakpoint
CREATE INDEX "comments_slug_idx" ON "comments" USING btree ("article_slug");