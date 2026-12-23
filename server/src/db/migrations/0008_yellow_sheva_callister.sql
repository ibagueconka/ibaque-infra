CREATE TABLE "newsletter_issues" (
	"slug" varchar(200) PRIMARY KEY NOT NULL,
	"titulo" varchar(300) NOT NULL,
	"publicado_en" timestamp with time zone NOT NULL,
	"destinatarios" integer DEFAULT 0 NOT NULL,
	"enviado_en" timestamp with time zone DEFAULT now() NOT NULL
);
