import { eq } from "drizzle-orm";
import type { TransactionDrizzle } from "@/db/client";
import { entreprise } from "@/db/schema";
import { formaterFCFAPourPDF as formaterFCFA } from "@/lib/facturation/calcul";
import { dateDouala } from "@/lib/comptabilite/livres";
import type { Traducteur } from "@/lib/i18n/catalogue";
import { lireValorisation } from "./valorisation";
import { listerDepots } from "./depots";
import { lireAReapprovisionner } from "./reapprovisionnement";
import { lirePeremptions } from "./lots";

/**
 * États du stock à télécharger en PDF ou pour Excel (2026-12-09) : Valeur du stock, À réapprovisionner, Péremptions. UNE seule lecture et UN
 * seul tableau pour le PDF et le CSV — la même lecture que la page correspondante, jamais un second calcul. Chaque cellule porte son texte
 * lisible (« 15 000 FCFA ») ET sa valeur brute (15000) : le PDF affiche l'un, le fichier Excel l'autre, pour pouvoir calculer dedans.
 */
export type Cellule = { texte: string; brut: string };
export type ColonneEtat = { titre: string; droite: boolean; poids: number };
export type EtatStock = {
  titre: string;
  sousTitre: string | null;
  resume: { libelle: string; valeur: string }[];
  colonnes: ColonneEtat[];
  lignes: Cellule[][];
  vide: string;
  /** Début du nom de fichier (sans extension, sans date). */
  fichier: string;
};
export type VueEtat = "valeur" | "reappro" | "peremptions";
export const VUES_ETAT: VueEtat[] = ["valeur", "reappro", "peremptions"];

const texte = (s: string): Cellule => ({ texte: s, brut: s });
const nombre = (n: number): Cellule => ({ texte: String(n), brut: String(n) });
const montant = (n: number): Cellule => ({ texte: formaterFCFA(n), brut: String(n) });

/** Date du jour à l'heure de Douala (UTC+1), au format AAAA-MM-JJ. */
export function jourDouala(): string {
  return new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Valeur du stock à une date et pour un dépôt : mêmes règles que la page (date future refusée → aujourd'hui, dépôt relu parmi ceux de l'entreprise). */
async function etatValeur(tx: TransactionDrizzle, entrepriseId: string, params: URLSearchParams, t: Traducteur): Promise<EtatStock> {
  const depots = await listerDepots(tx, entrepriseId);
  const depotChoisi = depots.find((d) => d.id === params.get("depot")) ?? null;
  const demande = params.get("date") ?? "";
  const jour = demande && /^\d{4}-\d{2}-\d{2}$/.test(demande) && demande <= jourDouala() ? demande : jourDouala();
  const jusquau = jour === jourDouala() ? new Date() : dateDouala(jour, true) ?? new Date();
  const valorisation = await lireValorisation(tx, entrepriseId, jusquau, depotChoisi?.id ?? null);
  return {
    titre: t("Valeur du stock"),
    sousTitre: `${t("Valeur au")} ${jour.split("-").reverse().join("/")} — ${depotChoisi ? depotChoisi.nom : t("Tous les dépôts")}`,
    resume: [{ libelle: t("Valeur totale du stock"), valeur: formaterFCFA(valorisation.total) }],
    colonnes: [
      { titre: t("Produit"), droite: false, poids: 3 },
      { titre: t("En stock"), droite: true, poids: 1 },
      { titre: t("Coût moyen"), droite: true, poids: 1.4 },
      { titre: t("Valeur"), droite: true, poids: 1.4 },
    ],
    lignes: valorisation.lignes.map((l) => [texte(l.nom), nombre(l.stockActuel), montant(l.coutMoyen), montant(l.valeur)]),
    vide: t("Aucun produit suivi en stock."),
    fichier: `valeur-stock-${jour}`,
  };
}

async function etatReappro(tx: TransactionDrizzle, entrepriseId: string, t: Traducteur): Promise<EtatStock> {
  const { lignes, fournisseurs } = await lireAReapprovisionner(tx, entrepriseId);
  const nomFournisseur = new Map(fournisseurs.map((f) => [f.id, f.nom]));
  return {
    titre: t("À réapprovisionner"),
    sousTitre: null,
    resume: [],
    colonnes: [
      { titre: t("Produit"), droite: false, poids: 3 },
      { titre: t("Situation"), droite: false, poids: 1.3 },
      { titre: t("En stock"), droite: true, poids: 1 },
      { titre: t("Seuil d'alerte"), droite: true, poids: 1 },
      { titre: t("Déjà commandé"), droite: true, poids: 1.2 },
      { titre: t("À commander"), droite: true, poids: 1.2 },
      { titre: t("Fournisseur"), droite: false, poids: 2 },
    ],
    lignes: lignes.map((l) => [
      texte(l.nom),
      texte(l.niveau === "RUPTURE" ? t("En rupture") : t("Stock bas")),
      nombre(l.stockActuel),
      l.seuilAlerte === null ? texte("") : nombre(l.seuilAlerte),
      nombre(l.enCommande),
      nombre(l.quantiteSuggeree),
      texte(l.fournisseurId ? (nomFournisseur.get(l.fournisseurId) ?? "") : ""),
    ]),
    vide: t("Rien à commander."),
    fichier: `a-reapprovisionner-${jourDouala()}`,
  };
}

async function etatPeremptions(tx: TransactionDrizzle, entrepriseId: string, t: Traducteur): Promise<EtatStock> {
  const lignes = await lirePeremptions(tx, entrepriseId);
  const valeurPerimee = lignes.filter((l) => l.statut === "PERIME").reduce((s, l) => s + l.valeur, 0);
  return {
    titre: t("Péremptions"),
    sousTitre: null,
    resume: valeurPerimee > 0 ? [{ libelle: t("Valeur du stock périmé"), valeur: formaterFCFA(valeurPerimee) }] : [],
    colonnes: [
      { titre: t("Produit"), droite: false, poids: 3 },
      { titre: t("Lot"), droite: false, poids: 1.3 },
      { titre: t("Date de péremption"), droite: false, poids: 1.5 },
      { titre: t("Quantité"), droite: true, poids: 1 },
      { titre: t("Valeur"), droite: true, poids: 1.4 },
      { titre: t("Situation"), droite: false, poids: 1.8 },
    ],
    lignes: lignes.map((l) => [
      texte(l.produit),
      texte(l.numeroLot),
      texte(l.datePeremption.split("-").reverse().join("/")),
      nombre(l.quantite),
      montant(l.valeur),
      texte(l.statut === "PERIME" ? t("Périmé depuis {n} j", { n: Math.abs(l.jours) }) : l.jours === 0 ? t("Périme aujourd'hui") : t("Dans {n} j", { n: l.jours })),
    ]),
    vide: t("Rien à surveiller."),
    fichier: `peremptions-${jourDouala()}`,
  };
}

export async function construireEtat(tx: TransactionDrizzle, entrepriseId: string, vue: VueEtat, params: URLSearchParams, t: Traducteur): Promise<EtatStock> {
  if (vue === "valeur") return etatValeur(tx, entrepriseId, params, t);
  if (vue === "reappro") return etatReappro(tx, entrepriseId, t);
  return etatPeremptions(tx, entrepriseId, t);
}

export async function nomEtLogoEntreprise(tx: TransactionDrizzle, entrepriseId: string) {
  const [e] = await tx.select({ nom: entreprise.nom, niu: entreprise.niu, logoCleStockage: entreprise.logoCleStockage, logoTypeMime: entreprise.logoTypeMime }).from(entreprise).where(eq(entreprise.id, entrepriseId));
  return { nom: e?.nom ?? "", niu: e?.niu ?? null, logoCleStockage: e?.logoCleStockage ?? null, logoTypeMime: e?.logoTypeMime ?? null };
}
