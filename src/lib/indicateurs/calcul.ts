/**
 * Règles pures des indicateurs commerciaux (2026-12-13) : pourcentages, variations, mois de Douala, verdict « valeur d'un client ≥ 3 × son coût
 * d'acquisition ». Aucune lecture en base ici : tout est testable sans réseau (voir `lecture.ts` pour les données).
 */

/** Part de `partie` dans `total`, en pourcentage (un chiffre après la virgule) ; nul quand le total est inconnu ou nul. */
export function pourcentage(partie: number | null, total: number | null): number | null {
  if (partie === null || total === null || total <= 0) return null;
  return Math.round((partie / total) * 1000) / 10;
}

/** Évolution relative en % entre deux valeurs (nul quand l'ancienne est inconnue ou nulle : on ne divise jamais par zéro). */
export function variation(actuel: number | null, precedent: number | null): number | null {
  if (actuel === null || precedent === null || precedent === 0) return null;
  return Math.round(((actuel - precedent) / Math.abs(precedent)) * 1000) / 10;
}

/** Division entière arrondie, nulle sans dénominateur (panier moyen, CAC…). */
export function moyenne(somme: number | null, nombre: number | null): number | null {
  if (somme === null || nombre === null || nombre <= 0) return null;
  return Math.round(somme / nombre);
}

export const MOIS_VALIDE = /^\d{4}-(0[1-9]|1[0-2])$/;
export function moisValide(texte: unknown): texte is string {
  return typeof texte === "string" && MOIS_VALIDE.test(texte);
}

/** Mois « AAAA-MM » d'un instant, à l'heure de Douala (UTC+1, sans heure d'été). */
export function moisDeDouala(instant: Date): string {
  return new Date(instant.getTime() + 3600_000).toISOString().slice(0, 7);
}

export function moisPrecedent(mois: string): string {
  const [a, m] = mois.split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
}

export function moisSuivant(mois: string): string {
  const [a, m] = mois.split("-").map(Number);
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
}

/** Début du mois à minuit heure de Douala (c'est-à-dire 23 h UTC la veille). */
export function debutMoisDouala(mois: string): Date {
  return new Date(`${mois}-01T00:00:00+01:00`);
}

/** Les `n` derniers mois jusqu'à `fin` compris, du plus ancien au plus récent. */
export function derniersMois(fin: string, n: number): string[] {
  const liste = [fin];
  while (liste.length < n) liste.unshift(moisPrecedent(liste[0]));
  return liste;
}

export type EtapeEntonnoir = { cle: "visiteurs" | "leads" | "qualifies" | "clients"; nombre: number | null };
export type PassageEtape = { de: EtapeEntonnoir["cle"]; vers: EtapeEntonnoir["cle"]; taux: number | null; perdus: number | null };

/** Taux de passage entre deux étapes consécutives de l'entonnoir (nul quand l'une des deux étapes n'est pas connue). */
export function passages(etapes: EtapeEntonnoir[]): PassageEtape[] {
  const resultat: PassageEtape[] = [];
  for (let i = 1; i < etapes.length; i++) {
    const avant = etapes[i - 1];
    const apres = etapes[i];
    const connu = avant.nombre !== null && apres.nombre !== null;
    resultat.push({ de: avant.cle, vers: apres.cle, taux: connu ? pourcentage(apres.nombre, avant.nombre) : null, perdus: connu ? Math.max(0, (avant.nombre as number) - (apres.nombre as number)) : null });
  }
  return resultat;
}

/** L'étape où l'entonnoir « fuit » le plus : le plus faible taux de passage connu (nulle s'il n'y en a aucun). */
export function etapeLaPlusFaible(p: PassageEtape[]): PassageEtape | null {
  const connus = p.filter((x) => x.taux !== null);
  if (connus.length === 0) return null;
  return connus.reduce((pire, x) => ((x.taux as number) < (pire.taux as number) ? x : pire));
}

/**
 * Marge brute (2026-12-14) : seules les lignes de facture dont le coût est CONNU (produit avec un coût moyen ou un prix d'achat renseigné) entrent dans le
 * calcul ; une ligne sans produit ou sans coût n'est jamais « supposée à 100 % de marge ». `couverture` dit quelle part du chiffre d'affaires a pu être calculée.
 */
export type MargeBrute = { tauxMarge: number | null; marge: number; couverture: number };

export function calculerMarge(p: { caLignes: number; caAvecCout: number; cout: number }): MargeBrute {
  if (p.caAvecCout <= 0) return { tauxMarge: null, marge: 0, couverture: 0 };
  const marge = p.caAvecCout - p.cout;
  return {
    tauxMarge: Math.round((marge / p.caAvecCout) * 1000) / 10,
    marge,
    couverture: p.caLignes > 0 ? Math.min(100, Math.round((p.caAvecCout / p.caLignes) * 1000) / 10) : 0,
  };
}

/** Valeur d'un client calculée sur la marge : la valeur sur chiffre d'affaires × le taux de marge connu. Nulle si l'un des deux manque. */
export function valeurSurMarge(valeurClient: number | null, tauxMarge: number | null): number | null {
  if (valeurClient === null || tauxMarge === null) return null;
  return Math.round(valeurClient * (tauxMarge / 100));
}

export type VerdictValeurClient = "SAIN" | "SOUS_LA_REGLE" | "INCONNU";
/** Règle de santé du cours : la valeur d'un client doit valoir au moins 3 fois ce que coûte son acquisition. */
export const RATIO_SANTE = 3;

export function ratioValeurCac(valeurClient: number | null, cac: number | null): number | null {
  if (valeurClient === null || cac === null || cac <= 0) return null;
  return Math.round((valeurClient / cac) * 10) / 10;
}

export function verdictValeurCac(ratio: number | null): VerdictValeurClient {
  if (ratio === null) return "INCONNU";
  return ratio >= RATIO_SANTE ? "SAIN" : "SOUS_LA_REGLE";
}

export type EntreeSimulation = {
  visiteurs: number;
  /** Taux de conversion visiteurs → nouveaux clients, en pourcentage (0,8 pour 0,8 %). */
  tauxConversion: number;
  panierMoyen: number;
  depensesMarketing: number;
  /** Valeur d'un client observée sur 12 mois (nulle si inconnue) : sert au rapport valeur ÷ coût d'acquisition. */
  valeurClient: number | null;
};

export type ResultatSimulation = { nouveauxClients: number; chiffreAffaires: number; cac: number | null; ratio: number | null; verdict: VerdictValeurClient };

/** « Et si… ? » : ce que donneraient d'autres hypothèses pour un mois (même logique que les indicateurs réels, jamais un second calcul différent). */
export function simuler(e: EntreeSimulation): ResultatSimulation {
  const nouveauxClients = Math.max(0, Math.round((e.visiteurs * e.tauxConversion) / 100));
  const chiffreAffaires = nouveauxClients * Math.max(0, Math.round(e.panierMoyen));
  const cac = moyenne(e.depensesMarketing, nouveauxClients);
  const ratio = ratioValeurCac(e.valeurClient, cac);
  return { nouveauxClients, chiffreAffaires, cac, ratio, verdict: verdictValeurCac(ratio) };
}

export type PointSerie = { mois: string; chiffreAffaires: number; commandes: number; nouveauxClients: number; leadsCrees: number };
