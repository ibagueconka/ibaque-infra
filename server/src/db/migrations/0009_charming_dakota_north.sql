ALTER TABLE "subscribers" ADD COLUMN "token_baja" varchar(64);--> statement-breakpoint
CREATE UNIQUE INDEX "subscribers_token_baja_key" ON "subscribers" USING btree ("token_baja");