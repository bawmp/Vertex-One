import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { avecEntreprise, db } from "@/db/client";
import { entreprise, modeleEmail } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { LIBELLES_MESSAGE_CLIENT, TYPES_MODELE_MESSAGE_CLIENT, elementsACompleter, estModeleMessageClient, interpoler, modeleParDefaut, recupererModele, variablesDuType } from "@/lib/email/modeles";
import { supprimerEntrepriseDeTest } from "./aide-nettoyage";

describe("Modèle de message « biométrie disponible » — texte et règles", () => {
  const defaut = modeleParDefaut("MESSAGE_BIOMETRIE");

  test("c'est un modèle de message écrit à la main, avec son libellé et ses variables", () => {
    expect(estModeleMessageClient("MESSAGE_BIOMETRIE")).toBe(true);
    expect(TYPES_MODELE_MESSAGE_CLIENT).toContain("MESSAGE_BIOMETRIE");
    expect(LIBELLES_MESSAGE_CLIENT.MESSAGE_BIOMETRIE).toBe("Biométrie disponible (assistance visa)");
    expect(variablesDuType("MESSAGE_BIOMETRIE").map((v) => v.cle)).toEqual(["client", "entreprise"]);
  });

  test("le texte annonce la biométrie, dit quoi faire, et ne promet ni délai ni résultat", () => {
    expect(defaut.objet).toContain("biométrie");
    expect(defaut.corps).toContain("{{client}}");
    expect(defaut.corps).toContain("{{entreprise}}");
    expect(defaut.corps).toContain("empreintes digitales et photo");
    expect(defaut.corps).toContain("passeport original");
    expect(defaut.corps).toContain("répondez simplement à cet email avec votre reçu");
    expect(defaut.corps).not.toMatch(/garanti|assuré|sera accepté|visa sera/i);
    expect(defaut.corps).not.toMatch(/\d+ ?(jours|semaines|mois)/i); // aucun délai inventé
  });

  test("les éléments à compléter sont entre crochets, et l'envoi reste bloqué tant qu'il en reste", () => {
    expect(elementsACompleter(defaut.corps).sort()).toEqual(["[adresse du centre]", "[autres pièces demandées]", "[date limite]", "[lien de prise de rendez-vous]", "[lien de suivi]"]);
    const rempli = interpoler(defaut.corps, { client: "Awa Nkolo", entreprise: "Global Mobility" })
      .replaceAll("[lien de prise de rendez-vous]", "https://exemple.test/rdv")
      .replaceAll("[adresse du centre]", "Douala, Akwa")
      .replaceAll("[date limite]", "15 janvier")
      .replaceAll("[autres pièces demandées]", "2 photos")
      .replaceAll("[lien de suivi]", "https://exemple.test/suivi/abc");
    expect(rempli).toContain("Bonjour Awa Nkolo,");
    expect(rempli.trimEnd().endsWith("Global Mobility")).toBe(true);
    expect(rempli).not.toContain("{{");
    expect(elementsACompleter(rempli)).toEqual([]);
  });
});

describe("Modèle de message « biométrie disponible » — base réelle", () => {
  const suffixe = Math.random().toString(36).slice(2, 8);
  const nomA = `TEST Biometrie A ${suffixe}`;
  const nomB = `TEST Biometrie B ${suffixe}`;
  let entA = "";
  let entB = "";

  beforeAll(async () => {
    const [a] = await db.insert(entreprise).values({ nom: nomA, secteurProfil: "immigration" }).returning({ id: entreprise.id });
    const [b] = await db.insert(entreprise).values({ nom: nomB, secteurProfil: "immigration" }).returning({ id: entreprise.id });
    entA = a.id;
    entB = b.id;
  }, 60_000);

  afterAll(async () => {
    await supprimerEntrepriseDeTest(nomA);
    await supprimerEntrepriseDeTest(nomB);
  }, 120_000);

  test("texte par défaut sans personnalisation ; personnalisé par une entreprise : le sien, sans fuite vers l'autre", async () => {
    expect(await avecEntreprise(entA, (tx) => recupererModele(tx, entA, "MESSAGE_BIOMETRIE"))).toEqual(modeleParDefaut("MESSAGE_BIOMETRIE"));

    await avecEntreprise(entA, (tx) => tx.insert(modeleEmail).values({ entrepriseId: entA, type: "MESSAGE_BIOMETRIE", objet: "Objet de A", corps: "Corps de A {{client}}" }));
    expect(await avecEntreprise(entA, (tx) => recupererModele(tx, entA, "MESSAGE_BIOMETRIE"))).toEqual({ objet: "Objet de A", corps: "Corps de A {{client}}" });

    expect(await avecEntreprise(entB, (tx) => recupererModele(tx, entB, "MESSAGE_BIOMETRIE"))).toEqual(modeleParDefaut("MESSAGE_BIOMETRIE"));
    const vuParB = await avecEntreprise(entB, (tx) => tx.select().from(modeleEmail).where(and(eq(modeleEmail.entrepriseId, entA), eq(modeleEmail.type, "MESSAGE_BIOMETRIE"))));
    expect(vuParB).toEqual([]);
  }, 90_000);
});
