import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { avecEntreprise, db } from "@/db/client";
import { campagne, contact, deal, entreprise, facture, indicateurMensuel, interaction, lead, lienDesinscription, relanceProspect, utilisateur } from "@/db/schema";
import { enregistrerChiffresMois, lireIndicateursMois, lireValeurClient12Mois } from "@/lib/indicateurs/lecture";
import { desinscrire, obtenirOuCreerLienDesinscription, reabonner, trouverLienDesinscription, urlDesinscription } from "@/lib/marketing/desinscription";
import { resoudreSegment } from "@/lib/marketing/segments";
import { candidatsSequence } from "@/lib/crm/sequence-prospects-executer";
import { decider } from "@/lib/crm/sequence-prospects";
import { supprimerEntrepriseDeTest } from "./aide-nettoyage";

// Les e-mails ne partent jamais pour de vrai dans ce test : on capture ce qui AURAIT été envoyé.
const envois: { to: string; subject: string; html: string; headers?: Record<string, string> }[] = [];
vi.mock("@/lib/email/client", () => ({
  envoyerEmail: async (e: { to: string; subject: string; html: string; headers?: Record<string, string> }) => {
    envois.push(e);
    return { envoye: true };
  },
}));

/** Indicateurs commerciaux (chiffres du mois, isolation) et désinscription des messages marketing (2026-12-13). */
describe("Indicateurs et désinscription — base réelle", () => {
  const suffixe = Math.random().toString(36).slice(2, 8);
  const nomA = `TEST Indic A ${suffixe}`;
  const nomB = `TEST Indic B ${suffixe}`;
  let A = "";
  let B = "";
  let uA = "";
  let uB = "";
  const c: Record<string, string> = {};

  const jour = (iso: string) => new Date(`${iso}T10:00:00+01:00`);
  async function facturer(ent: string, user: string, contactId: string, numero: string, ht: number, dateEmission: Date, statut: "EMISE" | "ANNULEE" = "EMISE") {
    await avecEntreprise(ent, (tx) =>
      tx.insert(facture).values({ entrepriseId: ent, numero, contactId, assigneAId: user, montantHT: ht, montantTVA: 0, montantTTC: ht, dateEmission, dateEcheance: new Date(dateEmission.getTime() + 30 * 86_400_000), statut }),
    );
  }

  beforeAll(async () => {
    const [a] = await db.insert(entreprise).values({ nom: nomA, secteurProfil: "commerce" }).returning({ id: entreprise.id });
    const [b] = await db.insert(entreprise).values({ nom: nomB, secteurProfil: "commerce" }).returning({ id: entreprise.id });
    A = a.id;
    B = b.id;
    const [ua] = await db.insert(utilisateur).values({ entrepriseId: A, email: `indic-a-${suffixe}@vertexone.test`, nomComplet: "Admin Indic A", role: "ADMIN" }).returning({ id: utilisateur.id });
    const [ub] = await db.insert(utilisateur).values({ entrepriseId: B, email: `indic-b-${suffixe}@vertexone.test`, nomComplet: "Admin Indic B", role: "ADMIN" }).returning({ id: utilisateur.id });
    uA = ua.id;
    uB = ub.id;
    await avecEntreprise(A, async (tx) => {
      for (const k of ["c1", "c2", "c3"]) {
        const [x] = await tx.insert(contact).values({ entrepriseId: A, nom: `Client ${k}`, telephone: `+2376000${k}${suffixe}`.slice(0, 16), email: `${k}-${suffixe}@client.test`, assigneAId: uA }).returning({ id: contact.id });
        c[k] = x.id;
      }
      await tx.insert(deal).values({ entrepriseId: A, titre: "Affaire c1", contactId: c.c1, assigneAId: uA, statut: "PROPOSITION" });
      // 3 leads créés en novembre 2026 dont 1 qualifié en novembre, 1 lead créé en décembre
      await tx.insert(lead).values([
        { entrepriseId: A, nom: "Lead 1", telephone: "690000001", assigneAId: uA, creeLe: jour("2026-11-03") },
        { entrepriseId: A, nom: "Lead 2", telephone: "690000002", assigneAId: uA, creeLe: jour("2026-11-10"), statut: "QUALIFIE", qualifieLe: jour("2026-11-12") },
        { entrepriseId: A, nom: "Lead 3", telephone: "690000003", assigneAId: uA, creeLe: jour("2026-11-30") },
        { entrepriseId: A, nom: "Lead décembre", telephone: "690000004", assigneAId: uA, creeLe: jour("2026-12-01") },
      ]);
    });
    const cB = await avecEntreprise(B, async (tx) => {
      const [x] = await tx.insert(contact).values({ entrepriseId: B, nom: "Client B", telephone: "+237600000099", assigneAId: uB }).returning({ id: contact.id });
      return x.id;
    });
    // A : c1 en octobre (10 000) puis en novembre (20 000) ; c2 première facture en novembre (30 000) ; c3 annulée en novembre ; c2 aussi en décembre (hors mois)
    await facturer(A, uA, c.c1, `T-${suffixe}-1`, 10_000, jour("2026-10-10"));
    await facturer(A, uA, c.c1, `T-${suffixe}-2`, 20_000, jour("2026-11-05"));
    await facturer(A, uA, c.c2, `T-${suffixe}-3`, 30_000, jour("2026-11-12"));
    await facturer(A, uA, c.c3, `T-${suffixe}-4`, 40_000, jour("2026-11-20"), "ANNULEE");
    await facturer(A, uA, c.c2, `T-${suffixe}-5`, 50_000, jour("2026-12-02"));
    // B : une grosse facture en novembre qui ne doit JAMAIS compter chez A
    await facturer(B, uB, cB, `T-${suffixe}-B1`, 100_000, jour("2026-11-15"));
  }, 120_000);

  afterAll(async () => {
    await supprimerEntrepriseDeTest(nomA);
    await supprimerEntrepriseDeTest(nomB);
  }, 240_000);

  test("novembre 2026 : ventes, clients actifs, nouveaux clients, leads — sans compter la facture annulée ni celles d'un autre mois", async () => {
    const i = await avecEntreprise(A, (tx) => lireIndicateursMois(tx, A, "2026-11"));
    expect(i).toMatchObject({ commandes: 2, chiffreAffaires: 50_000, panierMoyen: 25_000, clientsActifs: 2, nouveauxClients: 1, leadsCrees: 3, qualifies: 1, visiteurs: null, depensesMarketing: null });
    // Rétention : c1 était actif en octobre et a racheté en novembre (1 sur 1)
    expect(i.clientsActifsMoisPrecedent).toBe(1);
    expect(i.clientsRevenus).toBe(1);
  });

  test("octobre 2026 : un seul client actif, qui est aussi un nouveau client ce mois-là", async () => {
    const i = await avecEntreprise(A, (tx) => lireIndicateursMois(tx, A, "2026-10"));
    expect(i).toMatchObject({ commandes: 1, chiffreAffaires: 10_000, clientsActifs: 1, nouveauxClients: 1, leadsCrees: 0 });
  });

  test("ISOLATION : l'autre entreprise ne voit jamais ces chiffres, et ses propres chiffres restent les siens", async () => {
    const chezB = await avecEntreprise(B, (tx) => lireIndicateursMois(tx, B, "2026-11"));
    expect(chezB).toMatchObject({ commandes: 1, chiffreAffaires: 100_000, nouveauxClients: 1, leadsCrees: 0 });
    // B demande pourtant les chiffres de A en passant l'identifiant de A : la protection par entreprise ne lui renvoie rien
    const volA = await avecEntreprise(B, (tx) => lireIndicateursMois(tx, A, "2026-11"));
    expect(volA).toMatchObject({ commandes: 0, chiffreAffaires: 0, clientsActifs: 0, leadsCrees: 0 });
  });

  test("chiffres saisis à la main : enregistrés, remplacés, effacés par une case vide, et propres à chaque entreprise", async () => {
    await avecEntreprise(A, (tx) => enregistrerChiffresMois(tx, A, uA, "2026-11", { visiteurs: 1000, depensesMarketing: 20_000 }));
    let i = await avecEntreprise(A, (tx) => lireIndicateursMois(tx, A, "2026-11"));
    expect(i).toMatchObject({ visiteurs: 1000, depensesMarketing: 20_000 });
    await avecEntreprise(A, (tx) => enregistrerChiffresMois(tx, A, uA, "2026-11", { visiteurs: 1200, depensesMarketing: null }));
    i = await avecEntreprise(A, (tx) => lireIndicateursMois(tx, A, "2026-11"));
    expect(i).toMatchObject({ visiteurs: 1200, depensesMarketing: null });
    const lignes = await avecEntreprise(A, (tx) => tx.select().from(indicateurMensuel).where(eq(indicateurMensuel.entrepriseId, A)));
    expect(lignes).toHaveLength(1); // un seul enregistrement par mois (remplacé, pas ajouté)
    const vuParB = await avecEntreprise(B, (tx) => tx.select().from(indicateurMensuel).where(eq(indicateurMensuel.entrepriseId, A)));
    expect(vuParB).toEqual([]);
  });

  test("valeur d'un client sur 12 mois : chiffre d'affaires hors taxe ÷ clients distincts, sans les factures annulées", async () => {
    // Jusqu'en novembre 2026 : 10 000 + 20 000 + 30 000 (la facture de 40 000 est annulée, celle de décembre est hors période) pour 2 clients
    const v = await avecEntreprise(A, (tx) => lireValeurClient12Mois(tx, A, "2026-11"));
    expect(v).toMatchObject({ chiffreAffaires: 60_000, clients: 2, valeurMoyenne: 30_000 });
    // Aucune ligne de facture ni coût de produit dans ce jeu de données : la marge n'est pas calculable (jamais inventée).
    expect(v.marge.tauxMarge).toBeNull();
  });

  describe("désinscription des messages marketing", () => {
    test("le lien d'un contact est unique par contact et par campagne, réutilisé ensuite, et se retrouve sans session par son jeton", async () => {
      const jeton = await avecEntreprise(A, (tx) => obtenirOuCreerLienDesinscription(tx, A, { contactId: c.c1 }));
      expect(jeton).toMatch(/^[A-Za-z0-9]{32}$/);
      expect(await avecEntreprise(A, (tx) => obtenirOuCreerLienDesinscription(tx, A, { contactId: c.c1 }))).toBe(jeton);
      expect(urlDesinscription(jeton)).toContain(`/desinscription/${jeton}`);
      const retrouve = await trouverLienDesinscription(jeton);
      expect(retrouve).toMatchObject({ entrepriseId: A, contactId: c.c1, leadId: null, campagneId: null, utiliseLe: null });
      // un jeton mal formé ou inconnu ne renvoie rien
      expect(await trouverLienDesinscription("court")).toBeNull();
      expect(await trouverLienDesinscription("x".repeat(32))).toBeNull();
      // l'autre entreprise ne lit jamais les liens de A
      expect(await avecEntreprise(B, (tx) => tx.select().from(lienDesinscription))).toEqual([]);
    });

    test("désinscrire pose la date, note l'historique une seule fois, et se défait par « Me réabonner »", async () => {
      const jeton = await avecEntreprise(A, (tx) => obtenirOuCreerLienDesinscription(tx, A, { contactId: c.c2 }));
      const r1 = await desinscrire(jeton);
      expect(r1).toEqual({ ok: true, nomEntreprise: nomA });
      await desinscrire(jeton); // une seconde confirmation ne change rien
      let [x] = await avecEntreprise(A, (tx) => tx.select({ d: contact.marketingDesinscritLe }).from(contact).where(eq(contact.id, c.c2)));
      expect(x.d).not.toBeNull();
      const notes = await avecEntreprise(A, (tx) => tx.select().from(interaction).where(and(eq(interaction.contactId, c.c2), eq(interaction.type, "note"))));
      expect(notes).toHaveLength(1);
      expect((await trouverLienDesinscription(jeton))?.utiliseLe).not.toBeNull();

      expect(await reabonner(jeton)).toEqual({ ok: true });
      [x] = await avecEntreprise(A, (tx) => tx.select({ d: contact.marketingDesinscritLe }).from(contact).where(eq(contact.id, c.c2)));
      expect(x.d).toBeNull();
      expect((await trouverLienDesinscription(jeton))?.utiliseLe).toBeNull();
      expect(await desinscrire("x".repeat(32))).toEqual({ ok: false });
    });

    test("un contact désinscrit est signalé dans le segment d'une campagne (pour être écarté de l'envoi)", async () => {
      let segment = await avecEntreprise(A, (tx) => resoudreSegment(tx, A, { statut: "PROPOSITION" }));
      expect(segment.map((s) => [s.id, s.marketingDesinscritLe])).toEqual([[c.c1, null]]);
      const jeton = await avecEntreprise(A, (tx) => obtenirOuCreerLienDesinscription(tx, A, { contactId: c.c1 }));
      await desinscrire(jeton);
      segment = await avecEntreprise(A, (tx) => resoudreSegment(tx, A, { statut: "PROPOSITION" }));
      expect(segment[0].marketingDesinscritLe).not.toBeNull();
    });

    test("le lien d'une campagne compte ses désinscriptions", async () => {
      const campagneId = await avecEntreprise(A, async (tx) => {
        const [k] = await tx.insert(campagne).values({ entrepriseId: A, nom: "Campagne test", canal: "EMAIL", contenu: "Bonjour", segment: { statut: "PROPOSITION" }, creeParId: uA }).returning({ id: campagne.id });
        return k.id;
      });
      const jetonCampagne = await avecEntreprise(A, (tx) => obtenirOuCreerLienDesinscription(tx, A, { contactId: c.c3, campagneId }));
      const jetonSimple = await avecEntreprise(A, (tx) => obtenirOuCreerLienDesinscription(tx, A, { contactId: c.c3 }));
      expect(jetonCampagne).not.toBe(jetonSimple);
      expect((await trouverLienDesinscription(jetonCampagne))?.campagneId).toBe(campagneId);
    });

    test("un prospect désinscrit sort de la séquence automatique : arrêt, motif noté, plus jamais candidat", async () => {
      const leadId = await avecEntreprise(A, async (tx) => {
        const [l] = await tx.insert(lead).values({ entrepriseId: A, nom: "Prospect STOP", telephone: "690111111", email: `stop-${suffixe}@prospect.test`, assigneAId: uA, statut: "QUALIFIE", qualifieLe: new Date(Date.now() - 10 * 86_400_000) }).returning({ id: lead.id });
        return l.id;
      });
      const avant = await avecEntreprise(A, (tx) => candidatsSequence(tx, 3));
      expect(avant.map((x) => x.id)).toContain(leadId);

      const jeton = await avecEntreprise(A, (tx) => obtenirOuCreerLienDesinscription(tx, A, { leadId }));
      await desinscrire(jeton);

      const apres = await avecEntreprise(A, (tx) => candidatsSequence(tx, 3));
      expect(apres.map((x) => x.id)).not.toContain(leadId);
      const [l] = await avecEntreprise(A, (tx) => tx.select().from(lead).where(eq(lead.id, leadId)));
      expect(l.marketingDesinscritLe).not.toBeNull();
      expect(l.sequenceArreteeLe).not.toBeNull();
      expect(l.sequenceArretMotif).toBe("desinscrit");
      const notes = await avecEntreprise(A, (tx) => tx.select().from(relanceProspect).where(and(eq(relanceProspect.leadId, leadId), eq(relanceProspect.canal, "note"))));
      expect(notes).toHaveLength(1);
      // même si la séquence était reprise, la décision reste « arrêtée » tant que la personne est désinscrite
      expect(decider({ statut: "QUALIFIE", convertiLe: null, email: "a@b.test", qualifieLe: new Date(), creeLe: new Date(), sequenceEtape: 0, sequenceDerniereLe: null, sequenceArreteeLe: null, marketingDesinscritLe: new Date(), derniereRelanceLe: null }, [3, 7, 14]).action).toBe("ARRETEE");
    });

    test("un e-mail de relance porte le lien de désinscription dans son pied et son en-tête List-Unsubscribe", async () => {
      const { envoyerEmailAuProspect } = await import("@/lib/crm/relance-email");
      const leadId = await avecEntreprise(A, async (tx) => {
        const [l] = await tx.insert(lead).values({ entrepriseId: A, nom: "Prospect lien", telephone: "690222222", email: `lien-${suffixe}@prospect.test`, assigneAId: uA }).returning({ id: lead.id });
        return l.id;
      });
      const jeton = await avecEntreprise(A, (tx) => obtenirOuCreerLienDesinscription(tx, A, { leadId }));
      envois.length = 0;
      const r = await envoyerEmailAuProspect({
        entrepriseId: A, leadId, rappelLe: null, destinataire: `lien-${suffixe}@prospect.test`, objet: "Bonjour", message: "Un message de test.", auteurId: null, automatique: true, expediteur: {},
        lienDesinscription: { url: urlDesinscription(jeton), libelle: "Se désinscrire en un clic" },
      });
      expect(r.envoye).toBe(true);
      expect(envois).toHaveLength(1);
      expect(envois[0].html).toContain(`/desinscription/${jeton}`);
      expect(envois[0].html).toContain("Se désinscrire en un clic");
      expect(envois[0].headers?.["List-Unsubscribe"]).toBe(`<${urlDesinscription(jeton)}>`);
    });
  });
});
