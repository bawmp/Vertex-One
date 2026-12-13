import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { avecEntreprise, db } from "@/db/client";
import { contact, contactEtiquette, emailEnvoye, entreprise, etiquette, evenementEmail, facture, lead, ligneFacture, produit, suiviEmailResend, utilisateur } from "@/db/schema";
import { executerBienvenueEntreprise } from "@/lib/crm/bienvenue-executer";
import { enregistrerEvenementResend } from "@/lib/email/suivi-enregistrement";
import { resoudreSegment } from "@/lib/marketing/segments";
import { lireValeurClient12Mois } from "@/lib/indicateurs/lecture";
import { supprimerEntrepriseDeTest } from "./aide-nettoyage";

// Aucun e-mail ne part pour de vrai : on capture ce qui AURAIT été envoyé.
type Envoi = { to: string; subject: string; html: string; headers?: Record<string, string> };
const envois: Envoi[] = [];
vi.mock("server-only", () => ({}));
vi.mock("@/lib/email/client", () => ({
  envoyerEmail: async (e: Envoi) => {
    envois.push(e);
    return { envoye: true, id: `resend-${envois.length}-${Math.random().toString(36).slice(2, 8)}` };
  },
}));
vi.mock("@/lib/email/logo", () => ({ enteteLogoEmail: async () => "" }));

/** Séquence de bienvenue, étiquettes, suivi des e-mails, marge (2026-12-14) — base réelle, isolation entre entreprises. */
describe("Bienvenue, étiquettes, suivi Resend, marge — base réelle", () => {
  const suffixe = Math.random().toString(36).slice(2, 8);
  const nomA = `TEST Bienv A ${suffixe}`;
  const nomB = `TEST Bienv B ${suffixe}`;
  let A = "";
  let B = "";
  let uA = "";
  let uB = "";
  const L: Record<string, string> = {};
  const emailLead = (k: string) => `${k}-${suffixe}@prospect.test`;

  beforeAll(async () => {
    const [a] = await db.insert(entreprise).values({ nom: nomA, secteurProfil: "commerce", sequenceBienvenueActive: true }).returning({ id: entreprise.id });
    const [b] = await db.insert(entreprise).values({ nom: nomB, secteurProfil: "commerce", sequenceBienvenueActive: true }).returning({ id: entreprise.id });
    A = a.id;
    B = b.id;
    const [ua] = await db.insert(utilisateur).values({ entrepriseId: A, email: `bienv-a-${suffixe}@vertexone.test`, nomComplet: "Admin A", role: "ADMIN" }).returning({ id: utilisateur.id });
    const [ub] = await db.insert(utilisateur).values({ entrepriseId: B, email: `bienv-b-${suffixe}@vertexone.test`, nomComplet: "Admin B", role: "ADMIN" }).returning({ id: utilisateur.id });
    uA = ua.id;
    uB = ub.id;
    const maintenant = new Date();
    await avecEntreprise(A, async (tx) => {
      const defs = [
        { k: "ok" },
        { k: "sansaccord", consentementMarketingLe: null },
        { k: "desinscrit", marketingDesinscritLe: maintenant },
        { k: "qualifie", statut: "QUALIFIE" as const },
        { k: "disqualifie", statut: "DISQUALIFIE" as const },
      ];
      for (const d of defs) {
        const { k, ...reste } = d;
        const [x] = await tx
          .insert(lead)
          .values({ entrepriseId: A, nom: `Lead ${k}`, telephone: "690000000", email: emailLead(k), assigneAId: uA, consentementMarketingLe: maintenant, ...reste })
          .returning({ id: lead.id });
        L[k] = x.id;
      }
    });
    await avecEntreprise(B, async (tx) => {
      const [x] = await tx.insert(lead).values({ entrepriseId: B, nom: "Lead B", telephone: "690000001", email: emailLead("b"), assigneAId: uB, consentementMarketingLe: maintenant }).returning({ id: lead.id });
      L.b = x.id;
    });
  }, 120_000);

  afterAll(async () => {
    await supprimerEntrepriseDeTest(nomA);
    await supprimerEntrepriseDeTest(nomB);
  }, 240_000);

  test("bienvenue : seul le lead avec accord, adresse, non désinscrit et non qualifié reçoit le premier e-mail, avec son lien de désinscription", async () => {
    envois.length = 0;
    const r = await executerBienvenueEntreprise(A);
    expect(r).toMatchObject({ active: true, envoyes: 1, echecs: 0 });
    const aMoi = envois.filter((e) => e.to.endsWith(`-${suffixe}@prospect.test`) && e.to.startsWith("ok-"));
    expect(aMoi).toHaveLength(1);
    expect(aMoi[0].html).toContain("/desinscription/");
    expect(aMoi[0].headers?.["List-Unsubscribe"]).toContain("/desinscription/");
    expect(envois.map((e) => e.to)).not.toContain(emailLead("sansaccord"));
    expect(envois.map((e) => e.to)).not.toContain(emailLead("desinscrit"));
    expect(envois.map((e) => e.to)).not.toContain(emailLead("qualifie"));
    expect(envois.map((e) => e.to)).not.toContain(emailLead("disqualifie"));
    expect(envois.map((e) => e.to)).not.toContain(emailLead("b"));
    const [ligne] = await avecEntreprise(A, (tx) => tx.select({ etape: lead.bienvenueEtape }).from(lead).where(eq(lead.id, L.ok)));
    expect(ligne.etape).toBe(1);
  });

  test("bienvenue : un second passage le même jour n'envoie rien de plus (l'étape suivante attend J+2)", async () => {
    envois.length = 0;
    const r = await executerBienvenueEntreprise(A);
    expect(r.envoyes).toBe(0);
    expect(envois).toHaveLength(0);
  });

  test("bienvenue : l'entreprise B n'envoie qu'à SES leads, jamais ceux de A ; désactivée, rien ne part", async () => {
    envois.length = 0;
    const r = await executerBienvenueEntreprise(B);
    expect(r.envoyes).toBe(1);
    expect(envois.map((e) => e.to)).toEqual([emailLead("b")]);
    await db.update(entreprise).set({ sequenceBienvenueActive: false }).where(eq(entreprise.id, B));
    envois.length = 0;
    const desactive = await executerBienvenueEntreprise(B, new Date(Date.now() + 3 * 86_400_000));
    expect(desactive.active).toBe(false);
    expect(envois).toHaveLength(0);
  });

  test("bienvenue : un lead arrêté (a répondu) ne reçoit plus rien, même quand l'étape suivante est due", async () => {
    await avecEntreprise(A, (tx) => tx.update(lead).set({ bienvenueArreteeLe: new Date(), bienvenueArretMotif: "a_repondu" }).where(eq(lead.id, L.ok)));
    envois.length = 0;
    const r = await executerBienvenueEntreprise(A, new Date(Date.now() + 3 * 86_400_000));
    expect(r.envoyes).toBe(0);
    expect(envois).toHaveLength(0);
  });

  test("étiquettes : visibles seulement dans leur entreprise ; le segment par étiquette ne ramène que les contacts de l'entreprise", async () => {
    const idA = await avecEntreprise(A, async (tx) => {
      const [c] = await tx.insert(contact).values({ entrepriseId: A, nom: "Contact A", telephone: "690111111", email: `ca-${suffixe}@c.test`, assigneAId: uA, consentementMarketingLe: new Date() }).returning({ id: contact.id });
      const [e] = await tx.insert(etiquette).values({ entrepriseId: A, nom: `VIP ${suffixe}`, couleur: "ORANGE" }).returning({ id: etiquette.id });
      await tx.insert(contactEtiquette).values({ entrepriseId: A, contactId: c.id, etiquetteId: e.id });
      return { contactId: c.id, etiquetteId: e.id };
    });
    const idB = await avecEntreprise(B, async (tx) => {
      const [c] = await tx.insert(contact).values({ entrepriseId: B, nom: "Contact B", telephone: "690222222", assigneAId: uB }).returning({ id: contact.id });
      const [e] = await tx.insert(etiquette).values({ entrepriseId: B, nom: `VIP ${suffixe}`, couleur: "BLEU" }).returning({ id: etiquette.id });
      await tx.insert(contactEtiquette).values({ entrepriseId: B, contactId: c.id, etiquetteId: e.id });
      return { contactId: c.id, etiquetteId: e.id };
    });
    // Le même nom d'étiquette peut exister dans deux entreprises ; chacune ne voit que la sienne.
    const vuesParB = await avecEntreprise(B, (tx) => tx.select({ id: etiquette.id }).from(etiquette));
    expect(vuesParB.map((x) => x.id)).toEqual([idB.etiquetteId]);
    const liensVusParA = await avecEntreprise(A, (tx) => tx.select({ id: contactEtiquette.id }).from(contactEtiquette).where(eq(contactEtiquette.etiquetteId, idB.etiquetteId)));
    expect(liensVusParA).toHaveLength(0);

    const segmentA = await avecEntreprise(A, (tx) => resoudreSegment(tx, A, { etiquetteId: idA.etiquetteId }));
    expect(segmentA.map((c) => c.id)).toEqual([idA.contactId]);
    expect(segmentA[0].consentementMarketingLe).not.toBeNull();
    // L'étiquette de B demandée depuis A ne ramène rien.
    const croise = await avecEntreprise(A, (tx) => resoudreSegment(tx, A, { etiquetteId: idB.etiquetteId }));
    expect(croise).toHaveLength(0);
    // Supprimer une étiquette la retire des contacts (cascade).
    await avecEntreprise(A, (tx) => tx.delete(etiquette).where(eq(etiquette.id, idA.etiquetteId)));
    const reste = await avecEntreprise(A, (tx) => tx.select({ id: contactEtiquette.id }).from(contactEtiquette).where(eq(contactEtiquette.contactId, idA.contactId)));
    expect(reste).toHaveLength(0);
  });

  test("suivi Resend : un événement est enregistré une fois (rejeu ignoré), isolé de l'autre entreprise ; un identifiant inconnu est ignoré", async () => {
    const resendId = `re_${suffixe}_1`;
    const cibles = await avecEntreprise(A, async (tx) => {
      const [c] = await tx.insert(contact).values({ entrepriseId: A, nom: "Destinataire", telephone: "690333333", email: `d-${suffixe}@c.test`, assigneAId: uA }).returning({ id: contact.id });
      const [mail] = await tx.insert(emailEnvoye).values({ entrepriseId: A, contactId: c.id, destinataire: `d-${suffixe}@c.test`, sujet: "Campagne", corpsHtml: "<p>x</p>", type: "CAMPAGNE", resendId }).returning({ id: emailEnvoye.id });
      await tx.insert(suiviEmailResend).values({ entrepriseId: A, resendId, emailEnvoyeId: mail.id, campagneId: null });
      return { contactId: c.id, mailId: mail.id };
    });

    expect(await enregistrerEvenementResend({ evenementId: `evt-${suffixe}-1`, type: "email.opened", resendId })).toBe("enregistre");
    expect(await enregistrerEvenementResend({ evenementId: `evt-${suffixe}-1`, type: "email.opened", resendId })).toBe("doublon");
    expect(await enregistrerEvenementResend({ evenementId: `evt-${suffixe}-2`, type: "email.clicked", resendId, lien: "https://exemple.test/offre" })).toBe("enregistre");
    expect(await enregistrerEvenementResend({ evenementId: `evt-${suffixe}-3`, type: "email.opened", resendId: "inconnu" })).toBe("ignore");
    expect(await enregistrerEvenementResend({ evenementId: `evt-${suffixe}-4`, type: "email.delivered", resendId })).toBe("ignore");

    const vusParA = await avecEntreprise(A, (tx) => tx.select({ type: evenementEmail.type, lien: evenementEmail.lien }).from(evenementEmail).where(eq(evenementEmail.emailEnvoyeId, cibles.mailId)));
    expect(vusParA.map((e) => e.type).sort()).toEqual(["CLIC", "OUVERT"]);
    expect(vusParA.find((e) => e.type === "CLIC")?.lien).toBe("https://exemple.test/offre");
    const vusParB = await avecEntreprise(B, (tx) => tx.select({ id: evenementEmail.id }).from(evenementEmail));
    expect(vusParB).toHaveLength(0);
    // B ne peut pas insérer un suivi au nom de A (écriture stricte).
    await expect(avecEntreprise(B, (tx) => tx.insert(suiviEmailResend).values({ entrepriseId: A, resendId: `re_${suffixe}_x`, emailEnvoyeId: cibles.mailId }))).rejects.toThrow();

    // Une plainte désinscrit le contact.
    expect(await enregistrerEvenementResend({ evenementId: `evt-${suffixe}-5`, type: "email.complained", resendId })).toBe("enregistre");
    const [apres] = await avecEntreprise(A, (tx) => tx.select({ d: contact.marketingDesinscritLe }).from(contact).where(and(eq(contact.id, cibles.contactId))));
    expect(apres.d).not.toBeNull();
  });

  test("marge : seules les lignes avec un coût connu comptent, et la couverture le dit", async () => {
    const r = await avecEntreprise(A, async (tx) => {
      const [c] = await tx.insert(contact).values({ entrepriseId: A, nom: "Acheteur", telephone: "690444444", assigneAId: uA }).returning({ id: contact.id });
      const [p] = await tx.insert(produit).values({ entrepriseId: A, nom: "Article coûteux", prixVente: 10_000, prixAchat: 0, coutMoyen: 6_000, creeParId: uA }).returning({ id: produit.id });
      const [f] = await tx.insert(facture).values({ entrepriseId: A, numero: `M-${suffixe}`, contactId: c.id, assigneAId: uA, montantHT: 30_000, montantTVA: 0, montantTTC: 30_000, dateEmission: new Date(), dateEcheance: new Date(Date.now() + 86_400_000), statut: "EMISE" }).returning({ id: facture.id });
      // 2 articles à 10 000 (coût 6 000) + 1 service à 10 000 sans produit (coût inconnu).
      await tx.insert(ligneFacture).values([
        { entrepriseId: A, factureId: f.id, produitId: p.id, designation: "Article", quantite: 2, prixUnitaire: 10_000 },
        { entrepriseId: A, factureId: f.id, designation: "Service", quantite: 1, prixUnitaire: 10_000 },
      ]);
      return lireValeurClient12Mois(tx, A, new Date().toISOString().slice(0, 7));
    });
    // Ligne avec coût : 20 000 de ventes, 12 000 de coût → marge 40 % ; couverture : 20 000 sur 30 000 = 66,7 %.
    expect(r.marge.tauxMarge).toBe(40);
    expect(r.marge.marge).toBe(8_000);
    expect(r.marge.couverture).toBe(66.7);
    const chezB = await avecEntreprise(B, (tx) => lireValeurClient12Mois(tx, B, new Date().toISOString().slice(0, 7)));
    expect(chezB.marge.tauxMarge).toBeNull();
  });
});
