-- Désinscription des messages marketing, bilan des campagnes et chiffres mensuels des indicateurs commerciaux (2026-12-13).
ALTER TABLE "lead" ADD COLUMN IF NOT EXISTS "marketing_desinscrit_le" timestamp;--> statement-breakpoint
ALTER TABLE "contact" ADD COLUMN IF NOT EXISTS "marketing_desinscrit_le" timestamp;--> statement-breakpoint
ALTER TABLE "campagne" ADD COLUMN IF NOT EXISTS "nb_cibles" integer;--> statement-breakpoint
ALTER TABLE "campagne" ADD COLUMN IF NOT EXISTS "nb_envoyes" integer;--> statement-breakpoint
ALTER TABLE "campagne" ADD COLUMN IF NOT EXISTS "nb_ignores_desinscrits" integer;--> statement-breakpoint
ALTER TABLE "campagne" ADD COLUMN IF NOT EXISTS "nb_sans_adresse" integer;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "lien_desinscription" (
	"id" text PRIMARY KEY NOT NULL,
	"entreprise_id" text NOT NULL,
	"jeton" text NOT NULL,
	"lead_id" text,
	"contact_id" text,
	"campagne_id" text,
	"cree_le" timestamp DEFAULT now() NOT NULL,
	"utilise_le" timestamp,
	CONSTRAINT "lien_desinscription_jeton_unique" UNIQUE("jeton")
);--> statement-breakpoint
ALTER TABLE "lien_desinscription" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "lien_desinscription" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DO $$ BEGIN
 CREATE POLICY "lecture_par_jeton_ou_entreprise" ON "lien_desinscription" AS PERMISSIVE FOR SELECT TO public USING ("lien_desinscription"."entreprise_id" = current_setting('app.entreprise_id', true) OR nullif(current_setting('app.entreprise_id', true), '') IS NULL);
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 CREATE POLICY "ecriture_entreprise" ON "lien_desinscription" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("lien_desinscription"."entreprise_id" = current_setting('app.entreprise_id', true));
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 CREATE POLICY "modification_entreprise" ON "lien_desinscription" AS PERMISSIVE FOR UPDATE TO public USING ("lien_desinscription"."entreprise_id" = current_setting('app.entreprise_id', true)) WITH CHECK ("lien_desinscription"."entreprise_id" = current_setting('app.entreprise_id', true));
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 CREATE POLICY "suppression_entreprise" ON "lien_desinscription" AS PERMISSIVE FOR DELETE TO public USING ("lien_desinscription"."entreprise_id" = current_setting('app.entreprise_id', true));
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "lien_desinscription" ADD CONSTRAINT "lien_desinscription_entreprise_id_fk" FOREIGN KEY ("entreprise_id") REFERENCES "public"."entreprise"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "lien_desinscription" ADD CONSTRAINT "lien_desinscription_lead_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."lead"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "lien_desinscription" ADD CONSTRAINT "lien_desinscription_contact_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contact"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "lien_desinscription" ADD CONSTRAINT "lien_desinscription_campagne_id_fk" FOREIGN KEY ("campagne_id") REFERENCES "public"."campagne"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lien_desinscription_entreprise_idx" ON "lien_desinscription" USING btree ("entreprise_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lien_desinscription_campagne_idx" ON "lien_desinscription" USING btree ("campagne_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "indicateur_mensuel" (
	"id" text PRIMARY KEY NOT NULL,
	"entreprise_id" text NOT NULL,
	"mois" text NOT NULL,
	"visiteurs" integer,
	"depenses_marketing" integer,
	"modifie_le" timestamp DEFAULT now() NOT NULL,
	"modifie_par_id" text
);--> statement-breakpoint
ALTER TABLE "indicateur_mensuel" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "indicateur_mensuel" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DO $$ BEGIN
 CREATE POLICY "isolation_entreprise" ON "indicateur_mensuel" AS PERMISSIVE FOR ALL TO public USING ("indicateur_mensuel"."entreprise_id" = current_setting('app.entreprise_id', true)) WITH CHECK ("indicateur_mensuel"."entreprise_id" = current_setting('app.entreprise_id', true));
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "indicateur_mensuel" ADD CONSTRAINT "indicateur_mensuel_entreprise_id_fk" FOREIGN KEY ("entreprise_id") REFERENCES "public"."entreprise"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "indicateur_mensuel" ADD CONSTRAINT "indicateur_mensuel_modifie_par_id_fk" FOREIGN KEY ("modifie_par_id") REFERENCES "public"."utilisateur"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "indicateur_mensuel_entreprise_mois_unique" ON "indicateur_mensuel" USING btree ("entreprise_id","mois");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "indicateur_mensuel_entreprise_idx" ON "indicateur_mensuel" USING btree ("entreprise_id");
