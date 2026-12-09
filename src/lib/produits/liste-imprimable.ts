import { and, eq } from "drizzle-orm";
import type { avecEntreprise } from "@/db/client";
import { entreprise, produit } from "@/db/schema";

/**
 * Liste des produits à imprimer ou à exporter (2026-12-09) : UNE seule lecture et UN seul tableau pour l'écran, le PDF et le fichier
 * Excel (CSV) — jamais deux calculs différents. Les produits masqués (`actif = false`) n'y figurent pas : une liste sert à proposer.
 */
export type OptionsListe = { description: boolean; code: boolean; achat: boolean; stock: boolean };

export type LigneListe = {
  id: string;
  nom: string;
  variante: string | null;
  description: string | null;
  codeBarres: string | null;
  prixVente: number;
  prixAchat: number;
  /** « 12 » ou « 12 kg » pour un bien dont le stock est suivi, null sinon (service, stock non suivi). */
  stock: string | null;
};

export type ListeProduits = {
  societe: { nom: string; niu: string | null; logoCleStockage: string | null; logoTypeMime: string | null; gereStock: boolean };
  lignes: LigneListe[];
};

type Transaction = Parameters<Parameters<typeof avecEntreprise>[1]>[0];

/** Lit la liste dans la transaction de l'entreprise (RLS) ; triée par nom, sans tenir compte des accents ni de la casse. */
export async function lireListeProduits(tx: Transaction, entrepriseId: string): Promise<ListeProduits> {
  const [societe] = await tx
    .select({ nom: entreprise.nom, niu: entreprise.niu, logoCleStockage: entreprise.logoCleStockage, logoTypeMime: entreprise.logoTypeMime, gereStock: entreprise.gereStock })
    .from(entreprise)
    .where(eq(entreprise.id, entrepriseId));
  const produits = await tx.select().from(produit).where(and(eq(produit.entrepriseId, entrepriseId), eq(produit.actif, true)));
  const lignes: LigneListe[] = produits
    .map((p) => ({
      id: p.id,
      nom: p.nom,
      variante: p.variante,
      description: p.description,
      codeBarres: p.codeBarres,
      prixVente: p.prixVente,
      prixAchat: p.prixAchat,
      stock: p.type === "BIEN" && p.suiviStock ? `${p.stockActuel}${p.unite ? ` ${p.unite}` : ""}` : null,
    }))
    .sort((a, b) => a.nom.localeCompare(b.nom, "fr", { sensitivity: "base" }));
  return { societe: { nom: societe?.nom ?? "", niu: societe?.niu ?? null, logoCleStockage: societe?.logoCleStockage ?? null, logoTypeMime: societe?.logoTypeMime ?? null, gereStock: societe?.gereStock === true }, lignes };
}

/** Colonnes demandées par l'adresse (`?description=1&code=1…`) ; le stock n'existe que pour une entreprise qui gère son stock. */
export function lireOptions(parametres: URLSearchParams, gereStock: boolean): OptionsListe {
  const coche = (nom: string) => parametres.get(nom) === "1";
  return { description: coche("description"), code: coche("code"), achat: coche("achat"), stock: gereStock && coche("stock") };
}

export function nomAvecVariante(l: Pick<LigneListe, "nom" | "variante">): string {
  return l.variante ? `${l.nom} — ${l.variante}` : l.nom;
}

/** Le tableau du fichier Excel : montants en nombres bruts (pour calculer dans le tableur), jamais « 1 500 FCFA ». */
export function tableauListe(lignes: LigneListe[], options: OptionsListe, libelles: { produit: string; description: string; code: string; stock: string; achat: string; vente: string }): { entetes: string[]; lignes: string[][] } {
  const entetes = [libelles.produit, ...(options.description ? [libelles.description] : []), ...(options.code ? [libelles.code] : []), ...(options.stock ? [libelles.stock] : []), ...(options.achat ? [libelles.achat] : []), libelles.vente];
  const corps = lignes.map((l) => [
    nomAvecVariante(l),
    ...(options.description ? [(l.description ?? "").replace(/\s*\r?\n\s*/g, " ")] : []),
    ...(options.code ? [l.codeBarres ?? ""] : []),
    ...(options.stock ? [l.stock ?? ""] : []),
    ...(options.achat ? [String(l.prixAchat)] : []),
    String(l.prixVente),
  ]);
  return { entetes, lignes: corps };
}
