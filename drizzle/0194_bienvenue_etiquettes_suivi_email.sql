-- Accord de recevoir des messages, séquence de bienvenue, étiquettes libres sur les contacts, suivi des ouvertures et des clics (2026-12-14).
ALTER TABLE "entreprise" ADD COLUMN IF NOT EXISTS "sequence_bienvenue_active" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "entreprise" ADD COLUMN IF NOT EXISTS "sequence_bienvenue_delais" text DEFAULT '0,2,4,7,10' NOT NULL;--> statement-breakpoint
ALTER TABLE "entreprise" ADD COLUMN IF NOT EXISTS "sequence_bienvenue_plafond" integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE "lead" ADD COLUMN IF NOT EXISTS "consentement_marketing_le" timestamp;--> statement-breakpoint
ALTER TABLE "lead" ADD COLUMN IF NOT EXISTS "bienvenue_etape" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "lead" ADD COLUMN IF NOT EXISTS "bienvenue_derniere_le" timestamp;--> statement-breakpoint
ALTER TABLE "lead" ADD COLUMN IF NOT EXISTS "bienvenue_arretee_le" timestamp;--> statement-breakpoint
ALTER TABLE "lead" ADD COLUMN IF NOT EXISTS "bienvenue_arret_motif" text;--> statement-breakpoint
ALTER TABLE "contact" ADD COLUMN IF NOT EXISTS "consentement_marketing_le" timestamp;--> statement-breakpoint
ALTER TABLE "campagne" ADD COLUMN IF NOT EXISTS "consentement_requis" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "campagne" ADD COLUMN IF NOT EXISTS "nb_sans_accord" integer;--> statement-breakpoint
ALTER TABLE "email_envoye" ADD COLUMN IF NOT EXISTS "campagne_id" text;--> statement-breakpoint
ALTER TABLE "email_envoye" ADD COLUMN IF NOT EXISTS "resend_id" text;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "etiquette" (
	"id" text PRIMARY KEY NOT NULL,
	"entreprise_id" text NOT NULL,
	"nom" text NOT NULL,
	"couleur" text DEFAULT 'BLEU' NOT NULL,
	"cree_le" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "etiquette" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "etiquette" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DO $$ BEGIN
 CREATE POLICY "isolation_entreprise" ON "etiquette" AS PERMISSIVE FOR ALL TO public USING ("etiquette"."entreprise_id" = current_setting('app.entreprise_id', true)) WITH CHECK ("etiquette"."entreprise_id" = current_setting('app.entreprise_id', true));
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "etiquette" ADD CONSTRAINT "etiquette_entreprise_id_fk" FOREIGN KEY ("entreprise_id") REFERENCES "public"."entreprise"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "etiquette_entreprise_nom_unique" ON "etiquette" USING btree ("entreprise_id","nom");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "etiquette_entreprise_idx" ON "etiquette" USING btree ("entreprise_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "contact_etiquette" (
	"id" text PRIMARY KEY NOT NULL,
	"entreprise_id" text NOT NULL,
	"contact_id" text NOT NULL,
	"etiquette_id" text NOT NULL,
	"cree_le" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "contact_etiquette" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "contact_etiquette" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DO $$ BEGIN
 CREATE POLICY "isolation_entreprise" ON "contact_etiquette" AS PERMISSIVE FOR ALL TO public USING ("contact_etiquette"."entreprise_id" = current_setting('app.entreprise_id', true)) WITH CHECK ("contact_etiquette"."entreprise_id" = current_setting('app.entreprise_id', true));
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "contact_etiquette" ADD CONSTRAINT "contact_etiquette_entreprise_id_fk" FOREIGN KEY ("entreprise_id") REFERENCES "public"."entreprise"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "contact_etiquette" ADD CONSTRAINT "contact_etiquette_contact_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contact"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "contact_etiquette" ADD CONSTRAINT "contact_etiquette_etiquette_id_fk" FOREIGN KEY ("etiquette_id") REFERENCES "public"."etiquette"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "contact_etiquette_unique" ON "contact_etiquette" USING btree ("contact_id","etiquette_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "contact_etiquette_entreprise_idx" ON "contact_etiquette" USING btree ("entreprise_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "contact_etiquette_etiquette_idx" ON "contact_etiquette" USING btree ("etiquette_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "suivi_email_resend" (
	"id" text PRIMARY KEY NOT NULL,
	"entreprise_id" text NOT NULL,
	"resend_id" text NOT NULL,
	"email_envoye_id" text NOT NULL,
	"campagne_id" text,
	"cree_le" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "suivi_email_resend_resend_id_unique" UNIQUE("resend_id")
);--> statement-breakpoint
ALTER TABLE "suivi_email_resend" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "suivi_email_resend" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DO $$ BEGIN
 CREATE POLICY "lecture_par_identifiant_ou_entreprise" ON "suivi_email_resend" AS PERMISSIVE FOR SELECT TO public USING ("suivi_email_resend"."entreprise_id" = current_setting('app.entreprise_id', true) OR nullif(current_setting('app.entreprise_id', true), '') IS NULL);
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 CREATE POLICY "ecriture_entreprise" ON "suivi_email_resend" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("suivi_email_resend"."entreprise_id" = current_setting('app.entreprise_id', true));
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "suivi_email_resend" ADD CONSTRAINT "suivi_email_resend_entreprise_id_fk" FOREIGN KEY ("entreprise_id") REFERENCES "public"."entreprise"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "suivi_email_resend_entreprise_idx" ON "suivi_email_resend" USING btree ("entreprise_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "evenement_email" (
	"id" text PRIMARY KEY NOT NULL,
	"entreprise_id" text NOT NULL,
	"email_envoye_id" text NOT NULL,
	"campagne_id" text,
	"type" text NOT NULL,
	"lien" text,
	"evenement_resend_id" text,
	"cree_le" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "evenement_email" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "evenement_email" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DO $$ BEGIN
 CREATE POLICY "isolation_entreprise" ON "evenement_email" AS PERMISSIVE FOR ALL TO public USING ("evenement_email"."entreprise_id" = current_setting('app.entreprise_id', true)) WITH CHECK ("evenement_email"."entreprise_id" = current_setting('app.entreprise_id', true));
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "evenement_email" ADD CONSTRAINT "evenement_email_entreprise_id_fk" FOREIGN KEY ("entreprise_id") REFERENCES "public"."entreprise"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "evenement_email_entreprise_idx" ON "evenement_email" USING btree ("entreprise_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "evenement_email_campagne_idx" ON "evenement_email" USING btree ("campagne_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "evenement_email_resend_unique" ON "evenement_email" USING btree ("evenement_resend_id");
