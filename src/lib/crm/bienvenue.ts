import { m } from "@/lib/i18n/catalogue";
import { aujourdhuiDouala, ajouterJours, ecartEnJours } from "@/lib/facturation/promesse-regles";

/**
 * Séquence de bienvenue (2026-12-14) — règles pures (aucun accès à la base), partagées par l'exécuteur planifié, les réglages et les tests.
 *
 * Principe : un NOUVEAU lead qui a donné son accord de recevoir des messages reçoit une petite série d'e-mails de présentation, aux jours choisis
 * après son arrivée (par défaut « 0,2,4,7,10 » : le jour même, puis 2, 4, 7 et 10 jours après). Elle s'arrête quand la personne répond, se désinscrit,
 * est qualifiée (la relance des prospects qualifiés prend le relais), disqualifiée ou devient cliente. DÉSACTIVÉE par défaut ; plafonnée par jour.
 */
export const BIENVENUE_DELAIS_PAR_DEFAUT = [0, 2, 4, 7, 10];
export const BIENVENUE_NB_MAX_ETAPES = 5;
export const BIENVENUE_DELAI_MAX_JOURS = 60;
export const BIENVENUE_PLAFOND_PAR_DEFAUT = 30;
export const BIENVENUE_PLAFOND_MAX = 200;
/** Un envoi dû depuis plus de ce nombre de jours (séquence activée tardivement) est abandonné : jamais un « bienvenue » tardif et absurde. */
export const BIENVENUE_RETARD_MAX_JOURS = 5;
/** Une relance faite à la main retarde l'e-mail de bienvenue de ce nombre de jours. */
export const BIENVENUE_ECART_APRES_RELANCE_JOURS = 2;

export type MotifArretBienvenue = "a_repondu" | "qualifie" | "desinscrit" | "manuel";

/** Pourquoi la personne reçoit ce message (ligne au bas de chaque e-mail de bienvenue ; le lien de désinscription suit). */
export const PIED_EMAIL_BIENVENUE = m("Vous recevez ce message parce que vous nous avez contactés et accepté de recevoir de nos nouvelles.");

export type ModeleBienvenue = { cle: string; libelle: string; objet: string; message: string };

/** Les cinq messages, dans l'ordre (le dernier sert aussi si la séquence compte moins d'étapes que de modèles : on prend celui de même rang). */
export const MODELES_BIENVENUE: ModeleBienvenue[] = [
  {
    cle: "accueil",
    libelle: m("Accueil"),
    objet: m("Bienvenue chez {entreprise}"),
    message: m("Bonjour {nom},\n\nMerci de nous avoir contactés. Nous avons bien reçu votre demande et nous sommes ravis de pouvoir vous aider.\n\nUn membre de notre équipe reviendra vers vous très vite. En attendant, n'hésitez pas à répondre à cet e-mail pour nous préciser votre besoin.\n\nCordialement,\n{entreprise}"),
  },
  {
    cle: "qui-sommes-nous",
    libelle: m("Qui sommes-nous"),
    objet: m("Ce que {entreprise} peut faire pour vous"),
    message: m("Bonjour {nom},\n\nPour mieux vous connaître : {entreprise} accompagne ses clients de A à Z, avec un suivi simple et transparent.\n\nSi vous avez une question, répondez simplement à cet e-mail : une vraie personne vous lira.\n\nCordialement,\n{entreprise}"),
  },
  {
    cle: "comment-ca-marche",
    libelle: m("Comment ça se passe"),
    objet: m("Comment nous travaillons ensemble"),
    message: m("Bonjour {nom},\n\nVoici comment les choses se passent avec nous : nous échangeons sur votre besoin, nous vous faisons une proposition claire, puis nous avançons à votre rythme.\n\nSouhaitez-vous que nous fassions le point ensemble ?\n\nCordialement,\n{entreprise}"),
  },
  {
    cle: "rappel",
    libelle: m("Rappel"),
    objet: m("Où en êtes-vous, {nom} ?"),
    message: m("Bonjour {nom},\n\nNous nous permettons de revenir vers vous : votre projet avance-t-il ? Si vous avez besoin d'un renseignement ou d'un devis, nous sommes là.\n\nCordialement,\n{entreprise}"),
  },
  {
    cle: "derniere-nouvelle",
    libelle: m("Dernier message"),
    objet: m("Un dernier mot de {entreprise}"),
    message: m("Bonjour {nom},\n\nC'est notre dernier message automatique. Si vous avez toujours besoin de nous, répondez simplement à cet e-mail et nous reprenons contact tout de suite.\n\nBien cordialement,\n{entreprise}"),
  },
];

/** Délais saisis (« 0, 2, 4, 7, 10 ») → entiers strictement croissants, 1 à 5 valeurs, de 0 à 60 jours. `null` si invalide : jamais une séquence « devinée ». */
export function lireDelaisBienvenue(texte: string | null | undefined): number[] | null {
  const morceaux = String(texte ?? "").split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
  if (morceaux.length < 1 || morceaux.length > BIENVENUE_NB_MAX_ETAPES) return null;
  const delais: number[] = [];
  for (const morceau of morceaux) {
    if (!/^\d{1,2}$/.test(morceau)) return null;
    const n = Number(morceau);
    if (n < 0 || n > BIENVENUE_DELAI_MAX_JOURS) return null;
    if (delais.length > 0 && n <= delais[delais.length - 1]) return null;
    delais.push(n);
  }
  return delais;
}

export function ecrireDelaisBienvenue(delais: number[]): string {
  return delais.join(",");
}

export type LeadBienvenue = {
  statut: string;
  convertiLe: Date | null;
  email: string | null;
  creeLe: Date;
  consentementMarketingLe: Date | null;
  marketingDesinscritLe: Date | null;
  bienvenueEtape: number;
  bienvenueArreteeLe: Date | null;
  /** Date de la relance la plus récente, tous canaux confondus (hors notes). */
  derniereRelanceLe: Date | null;
};

export type DecisionBienvenue =
  | { action: "ENVOYER"; etape: number }
  | { action: "ATTENDRE"; jour: string; etape: number }
  | { action: "PERIMEE"; etape: number }
  | { action: "TERMINEE" }
  | { action: "ARRETEE" }
  | { action: "SANS_ACCORD" }
  | { action: "SANS_EMAIL" }
  | { action: "NON_CONCERNE" };

/** Jour (AAAA-MM-JJ, heure de Douala) où l'e-mail de l'étape `etape` devient dû : toujours compté depuis l'arrivée du lead. */
export function jourPrevuBienvenue(creeLe: Date, etape: number, delais: number[]): string {
  return ajouterJours(aujourdhuiDouala(creeLe), delais[etape]);
}

/**
 * Que faire de ce lead aujourd'hui ? Rien s'il est qualifié (le relais est pris par la relance des prospects), disqualifié ou déjà client ; rien sans accord
 * ni adresse ; rien s'il est désinscrit ou arrêté. Un envoi dû depuis plus de 5 jours est abandonné (« PERIMEE »).
 */
export function deciderBienvenue(l: LeadBienvenue, delais: number[], maintenant: Date = new Date()): DecisionBienvenue {
  if (l.convertiLe || (l.statut !== "NOUVEAU" && l.statut !== "CONTACTE")) return { action: "NON_CONCERNE" };
  if (l.bienvenueArreteeLe || l.marketingDesinscritLe) return { action: "ARRETEE" };
  if (!l.consentementMarketingLe) return { action: "SANS_ACCORD" };
  if (l.bienvenueEtape >= delais.length) return { action: "TERMINEE" };
  if (!l.email) return { action: "SANS_EMAIL" };

  const aujourdhui = aujourdhuiDouala(maintenant);
  let jour = jourPrevuBienvenue(l.creeLe, l.bienvenueEtape, delais);
  if (ecartEnJours(jour, aujourdhui) > BIENVENUE_RETARD_MAX_JOURS) return { action: "PERIMEE", etape: l.bienvenueEtape };
  if (l.derniereRelanceLe) {
    const apresRelance = ajouterJours(aujourdhuiDouala(l.derniereRelanceLe), BIENVENUE_ECART_APRES_RELANCE_JOURS);
    if (apresRelance > jour) jour = apresRelance;
  }
  if (jour > aujourdhui) return { action: "ATTENDRE", jour, etape: l.bienvenueEtape };
  return { action: "ENVOYER", etape: l.bienvenueEtape };
}

/** Le modèle de l'étape `etape` (0 = premier e-mail). */
export function modeleBienvenue(etape: number): ModeleBienvenue {
  return MODELES_BIENVENUE[Math.min(Math.max(etape, 0), MODELES_BIENVENUE.length - 1)];
}
