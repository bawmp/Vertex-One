import { and, eq, gte, lt, ne, sql } from "drizzle-orm";
import type { TransactionDrizzle } from "@/db/client";
import { facture, indicateurMensuel, lead, ligneFacture, produit } from "@/db/schema";
import { calculerMarge, debutMoisDouala, derniersMois, moisDeDouala, moisPrecedent, moisSuivant, moyenne, type MargeBrute, type PointSerie } from "./calcul";

/**
 * Lecture des indicateurs commerciaux d'un mois (2026-12-13), SOUS la protection par entreprise (à appeler dans `avecEntreprise()`). Tout vient des données
 * de Vertex One, sauf deux chiffres que le logiciel ne peut pas deviner et que l'Administrateur saisit : les visiteurs (ou messages reçus) et les dépenses de
 * publicité du mois. Une facture annulée ne compte jamais. Le chiffre d'affaires est hors taxe.
 */
export type IndicateursMois = {
  mois: string;
  leadsCrees: number;
  qualifies: number;
  nouveauxClients: number;
  clientsActifs: number;
  commandes: number;
  chiffreAffaires: number;
  panierMoyen: number | null;
  visiteurs: number | null;
  depensesMarketing: number | null;
  /** Clients actifs le mois précédent qui ont acheté AUSSI ce mois-ci (base du taux de rétention). */
  clientsRevenus: number;
  clientsActifsMoisPrecedent: number;
};

export type ValeurClient = { chiffreAffaires: number; clients: number; valeurMoyenne: number | null; marge: MargeBrute };

export async function lireIndicateursMois(tx: TransactionDrizzle, entrepriseId: string, mois: string): Promise<IndicateursMois> {
  const debut = debutMoisDouala(mois);
  const fin = debutMoisDouala(moisSuivant(mois));
  const debutPrecedent = debutMoisDouala(moisPrecedent(mois));

  const [leadsCrees] = await tx.select({ n: sql<number>`count(*)::int` }).from(lead).where(and(eq(lead.entrepriseId, entrepriseId), gte(lead.creeLe, debut), lt(lead.creeLe, fin)));
  const [qualifies] = await tx.select({ n: sql<number>`count(*)::int` }).from(lead).where(and(eq(lead.entrepriseId, entrepriseId), gte(lead.qualifieLe, debut), lt(lead.qualifieLe, fin)));

  // Les factures de ce mois et du précédent (jamais les annulées) : de quoi calculer ventes, clients actifs et rétention.
  const lignes = await tx
    .select({ contactId: facture.contactId, dateEmission: facture.dateEmission, montantHT: facture.montantHT })
    .from(facture)
    .where(and(eq(facture.entrepriseId, entrepriseId), ne(facture.statut, "ANNULEE"), gte(facture.dateEmission, debutPrecedent), lt(facture.dateEmission, fin)));
  const ceMois = lignes.filter((l) => l.dateEmission >= debut);
  const moisPrec = lignes.filter((l) => l.dateEmission < debut);
  const actifs = new Set(ceMois.map((l) => l.contactId));
  const actifsPrecedents = new Set(moisPrec.map((l) => l.contactId));
  const revenus = [...actifsPrecedents].filter((id) => actifs.has(id)).length;

  // Nouveaux clients : ceux dont la PREMIÈRE facture (jamais annulée) tombe ce mois-ci.
  const premieres = await tx
    .select({ contactId: facture.contactId, premiere: sql<Date>`min(${facture.dateEmission})` })
    .from(facture)
    .where(and(eq(facture.entrepriseId, entrepriseId), ne(facture.statut, "ANNULEE")))
    .groupBy(facture.contactId);
  const nouveaux = premieres.filter((p) => {
    const d = new Date(p.premiere as unknown as string);
    return d >= debut && d < fin;
  }).length;

  const [saisie] = await tx.select().from(indicateurMensuel).where(and(eq(indicateurMensuel.entrepriseId, entrepriseId), eq(indicateurMensuel.mois, mois)));
  const ca = ceMois.reduce((s, l) => s + l.montantHT, 0);

  return {
    mois,
    leadsCrees: leadsCrees?.n ?? 0,
    qualifies: qualifies?.n ?? 0,
    nouveauxClients: nouveaux,
    clientsActifs: actifs.size,
    commandes: ceMois.length,
    chiffreAffaires: ca,
    panierMoyen: moyenne(ca, ceMois.length),
    visiteurs: saisie?.visiteurs ?? null,
    depensesMarketing: saisie?.depensesMarketing ?? null,
    clientsRevenus: revenus,
    clientsActifsMoisPrecedent: actifsPrecedents.size,
  };
}

/**
 * Valeur d'un client observée sur les 12 derniers mois jusqu'au mois demandé : chiffre d'affaires hors taxe ÷ nombre de clients distincts. C'est une
 * estimation prudente (elle ne connaît que ce qui s'est passé), qui sert de LTV à comparer au coût d'acquisition.
 */
export async function lireValeurClient12Mois(tx: TransactionDrizzle, entrepriseId: string, mois: string): Promise<ValeurClient> {
  const debut = debutMoisDouala(derniersMois(mois, 12)[0]);
  const fin = debutMoisDouala(moisSuivant(mois));
  const [r] = await tx
    .select({ ca: sql<number>`coalesce(sum(${facture.montantHT}), 0)::bigint`, clients: sql<number>`count(distinct ${facture.contactId})::int` })
    .from(facture)
    .where(and(eq(facture.entrepriseId, entrepriseId), ne(facture.statut, "ANNULEE"), gte(facture.dateEmission, debut), lt(facture.dateEmission, fin)));
  const ca = Number(r?.ca ?? 0);
  const clients = r?.clients ?? 0;

  // Marge brute des mêmes 12 mois : coût moyen du produit (à défaut son prix d'achat) × quantité, sur les lignes dont le coût est connu.
  const coutUnitaire = sql`coalesce(nullif(${produit.coutMoyen}, 0), nullif(${produit.prixAchat}, 0))`;
  const [m] = await tx
    .select({
      caLignes: sql<number>`coalesce(sum(round(${ligneFacture.quantite} * ${ligneFacture.prixUnitaire})), 0)::bigint`,
      caAvecCout: sql<number>`coalesce(sum(case when ${coutUnitaire} is not null then round(${ligneFacture.quantite} * ${ligneFacture.prixUnitaire}) else 0 end), 0)::bigint`,
      cout: sql<number>`coalesce(sum(case when ${coutUnitaire} is not null then round(${ligneFacture.quantite} * ${coutUnitaire}) else 0 end), 0)::bigint`,
    })
    .from(ligneFacture)
    .innerJoin(facture, eq(ligneFacture.factureId, facture.id))
    .leftJoin(produit, eq(ligneFacture.produitId, produit.id))
    .where(and(eq(facture.entrepriseId, entrepriseId), ne(facture.statut, "ANNULEE"), gte(facture.dateEmission, debut), lt(facture.dateEmission, fin)));
  const marge = calculerMarge({ caLignes: Number(m?.caLignes ?? 0), caAvecCout: Number(m?.caAvecCout ?? 0), cout: Number(m?.cout ?? 0) });
  return { chiffreAffaires: ca, clients, valeurMoyenne: moyenne(ca, clients), marge };
}

/** Enregistre (ou remplace) les chiffres saisis à la main d'un mois ; une case vide efface la valeur. */
export async function enregistrerChiffresMois(tx: TransactionDrizzle, entrepriseId: string, utilisateurId: string, mois: string, valeurs: { visiteurs: number | null; depensesMarketing: number | null }): Promise<void> {
  await tx
    .insert(indicateurMensuel)
    .values({ entrepriseId, mois, visiteurs: valeurs.visiteurs, depensesMarketing: valeurs.depensesMarketing, modifieParId: utilisateurId })
    .onConflictDoUpdate({ target: [indicateurMensuel.entrepriseId, indicateurMensuel.mois], set: { visiteurs: valeurs.visiteurs, depensesMarketing: valeurs.depensesMarketing, modifieLe: new Date(), modifieParId: utilisateurId } });
}

/**
 * L'évolution mois par mois sur `n` mois jusqu'à `fin` compris (graphique de la page) : chiffre d'affaires hors taxe, commandes, nouveaux clients
 * (première facture jamais annulée) et leads créés. Un mois sans activité vaut zéro, jamais « absent ».
 */
export async function lireSerieMensuelle(tx: TransactionDrizzle, entrepriseId: string, fin: string, n = 12): Promise<PointSerie[]> {
  const mois = derniersMois(fin, n);
  const debut = debutMoisDouala(mois[0]);
  const limite = debutMoisDouala(moisSuivant(fin));
  const serie = new Map<string, PointSerie>(mois.map((m) => [m, { mois: m, chiffreAffaires: 0, commandes: 0, nouveauxClients: 0, leadsCrees: 0 }]));

  const factures = await tx
    .select({ dateEmission: facture.dateEmission, montantHT: facture.montantHT })
    .from(facture)
    .where(and(eq(facture.entrepriseId, entrepriseId), ne(facture.statut, "ANNULEE"), gte(facture.dateEmission, debut), lt(facture.dateEmission, limite)));
  for (const f of factures) {
    const p = serie.get(moisDeDouala(f.dateEmission));
    if (p) {
      p.chiffreAffaires += f.montantHT;
      p.commandes += 1;
    }
  }

  const premieres = await tx
    .select({ premiere: sql<Date>`min(${facture.dateEmission})` })
    .from(facture)
    .where(and(eq(facture.entrepriseId, entrepriseId), ne(facture.statut, "ANNULEE")))
    .groupBy(facture.contactId);
  for (const x of premieres) {
    const p = serie.get(moisDeDouala(new Date(x.premiere as unknown as string)));
    if (p) p.nouveauxClients += 1;
  }

  const leads = await tx.select({ creeLe: lead.creeLe }).from(lead).where(and(eq(lead.entrepriseId, entrepriseId), gte(lead.creeLe, debut), lt(lead.creeLe, limite)));
  for (const l of leads) {
    const p = serie.get(moisDeDouala(l.creeLe));
    if (p) p.leadsCrees += 1;
  }
  return mois.map((m) => serie.get(m) as PointSerie);
}
