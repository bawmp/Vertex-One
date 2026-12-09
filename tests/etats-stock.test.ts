import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { db, avecEntreprise } from "@/db/client";
import { entreprise, lotStock, produit, utilisateur } from "@/db/schema";
import { construireEtat, jourDouala, nomEtLogoEntreprise } from "@/lib/produits/etats-stock";
import { lireListeProduits, tableauListe } from "@/lib/produits/liste-imprimable";
import { EtatStockPDF } from "@/lib/pdf/etat-stock";
import { ListeProduitsPDF } from "@/lib/pdf/liste-produits";
import { traducteur } from "@/lib/i18n/catalogue";
import { supprimerEntrepriseDeTest } from "./aide-nettoyage";

/** Téléchargements du stock (2026-12-09) : liste des produits, valeur du stock, à réapprovisionner, péremptions — mêmes données pour le PDF et le fichier Excel. */
describe("États du stock et liste des produits — base réelle", () => {
  const suffixe = Math.random().toString(36).slice(2, 8);
  const nomA = `TEST Etats A ${suffixe}`;
  const nomB = `TEST Etats B ${suffixe}`;
  let A: string;
  let B: string;
  const t = traducteur("fr");

  beforeAll(async () => {
    const [a] = await db.insert(entreprise).values({ nom: nomA, secteurProfil: "commerce", gereStock: true }).returning({ id: entreprise.id });
    const [b] = await db.insert(entreprise).values({ nom: nomB, secteurProfil: "commerce", gereStock: true }).returning({ id: entreprise.id });
    A = a.id;
    B = b.id;
    const [ua] = await db.insert(utilisateur).values({ entrepriseId: A, email: `etats-a-${suffixe}@vertexone.test`, nomComplet: "Admin Etats A", role: "ADMIN" }).returning({ id: utilisateur.id });
    const [ub] = await db.insert(utilisateur).values({ entrepriseId: B, email: `etats-b-${suffixe}@vertexone.test`, nomComplet: "Admin Etats B", role: "ADMIN" }).returning({ id: utilisateur.id });
    await avecEntreprise(A, async (tx) => {
      const p = (nom: string, v: Partial<typeof produit.$inferInsert>) => tx.insert(produit).values({ entrepriseId: A, type: "BIEN", nom, suiviStock: true, creeParId: ua.id, ...v }).returning({ id: produit.id });
      await p("Riz 25 kg", { stockActuel: 10, coutMoyen: 500, prixAchat: 500, prixVente: 800, seuilAlerte: 3, codeBarres: `RIZ${suffixe}` });
      await p("Huile", { stockActuel: 1, coutMoyen: 1000, prixAchat: 1000, prixVente: 1500, seuilAlerte: 5 }); // stock bas
      await p("Sucre masqué", { stockActuel: 4, coutMoyen: 300, prixVente: 400, actif: false });
      const [yaourt] = await p("Yaourt", { stockActuel: 6, coutMoyen: 200, prixVente: 350, suiviLots: true });
      await tx.insert(lotStock).values({ entrepriseId: A, produitId: yaourt.id, numeroLot: "L-001", datePeremption: new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10), quantite: 6 });
      await tx.insert(produit).values({ entrepriseId: A, type: "SERVICE", nom: "Livraison", prixVente: 2000, creeParId: ua.id });
    });
    await avecEntreprise(B, (tx) => tx.insert(produit).values({ entrepriseId: B, type: "BIEN", nom: "Produit de B", suiviStock: true, stockActuel: 99, coutMoyen: 50, prixVente: 70, creeParId: ub.id }));
  }, 90_000);

  afterAll(async () => {
    await supprimerEntrepriseDeTest(nomA);
    await supprimerEntrepriseDeTest(nomB);
  }, 240_000);

  test("liste des produits : triée, sans produit masqué ni produit d'une autre entreprise, stock seulement pour un bien suivi", async () => {
    const { societe, lignes } = await avecEntreprise(A, (tx) => lireListeProduits(tx, A));
    expect(societe).toMatchObject({ nom: nomA, gereStock: true });
    expect(lignes.map((l) => l.nom)).toEqual(["Huile", "Livraison", "Riz 25 kg", "Yaourt"]);
    expect(lignes.find((l) => l.nom === "Livraison")?.stock).toBeNull();
    expect(lignes.find((l) => l.nom === "Riz 25 kg")?.stock).toBe("10");
    const tableau = tableauListe(lignes, { description: false, code: true, achat: true, stock: true }, { produit: "Produit", description: "Description", code: "Code-barres", stock: "Stock", achat: "Prix d'achat", vente: "Prix de vente" });
    expect(tableau.entetes).toEqual(["Produit", "Code-barres", "Stock", "Prix d'achat", "Prix de vente"]);
    expect(tableau.lignes.find((l) => l[0] === "Riz 25 kg")).toEqual(["Riz 25 kg", `RIZ${suffixe}`, "10", "500", "800"]);
  }, 90_000);

  test("valeur du stock : stock × coût moyen, brut pour Excel, lisible pour le PDF ; une date future ou un dépôt d'ailleurs sont ignorés", async () => {
    const etat = await avecEntreprise(A, (tx) => construireEtat(tx, A, "valeur", new URLSearchParams({ date: "2999-01-01", depot: "depot-inconnu" }), t));
    expect(etat.titre).toBe("Valeur du stock");
    expect(etat.sousTitre).toContain(jourDouala().split("-").reverse().join("/"));
    const riz = etat.lignes.find((l) => l[0].texte === "Riz 25 kg")!;
    expect(riz.map((c) => c.brut)).toEqual(["Riz 25 kg", "10", "500", "5000"]);
    expect(etat.lignes.some((l) => l[0].texte === "Produit de B")).toBe(false);
  }, 90_000);

  test("à réapprovisionner : le produit bas avec la quantité à commander, jamais celui d'une autre entreprise", async () => {
    const etat = await avecEntreprise(A, (tx) => construireEtat(tx, A, "reappro", new URLSearchParams(), t));
    expect(etat.lignes.map((l) => l[0].texte)).toEqual(["Huile"]);
    expect(etat.lignes[0].map((c) => c.texte).slice(1, 4)).toEqual(["Stock bas", "1", "5"]);
    expect(Number(etat.lignes[0][5].brut)).toBeGreaterThan(0);
    expect(etat.colonnes).toHaveLength(7);
  }, 90_000);

  test("péremptions : le lot périmé avec sa valeur ; l'autre entreprise n'en voit aucun", async () => {
    const etat = await avecEntreprise(A, (tx) => construireEtat(tx, A, "peremptions", new URLSearchParams(), t));
    expect(etat.lignes).toHaveLength(1);
    expect(etat.lignes[0].map((c) => c.brut).slice(0, 2)).toEqual(["Yaourt", "L-001"]);
    expect(etat.lignes[0][4].brut).toBe("1200");
    expect(etat.lignes[0][5].texte).toMatch(/Périmé depuis 3 j/);
    expect(etat.resume).toHaveLength(1);
    const chezB = await avecEntreprise(B, (tx) => construireEtat(tx, B, "peremptions", new URLSearchParams(), t));
    expect(chezB.lignes).toHaveLength(0);
  }, 90_000);

  test("les PDF se génèrent (liste des produits et chaque état)", async () => {
    const entetePDF = async () => {
      const societe = await avecEntreprise(A, (tx) => nomEtLogoEntreprise(tx, A));
      return { nom: societe.nom, niu: societe.niu };
    };
    const { lignes } = await avecEntreprise(A, (tx) => lireListeProduits(tx, A));
    const liste = await renderToBuffer(
      createElement(ListeProduitsPDF as never, {
        entreprise: await entetePDF(),
        logoUrl: null,
        lignes,
        options: { description: true, code: true, achat: true, stock: true },
        libelles: { titre: "Liste des produits", produit: "Produit", code: "Code-barres", stock: "Stock", achat: "Prix d'achat", vente: "Prix de vente", edite: "Éditée", nombre: "4 produits.", aucun: "Aucun" },
        genereLe: new Date(),
      } as never) as never,
    );
    expect(liste.subarray(0, 5).toString()).toBe("%PDF-");
    for (const vue of ["valeur", "reappro", "peremptions"] as const) {
      const etat = await avecEntreprise(A, (tx) => construireEtat(tx, A, vue, new URLSearchParams(), t));
      const pdf = await renderToBuffer(createElement(EtatStockPDF as never, { entreprise: await entetePDF(), logoUrl: null, etat, edite: "Éditée", nombre: `${etat.lignes.length} lignes.`, genereLe: new Date() } as never) as never);
      expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
      expect(pdf.length).toBeGreaterThan(1500);
    }
  }, 90_000);
});
