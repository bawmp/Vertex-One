import { z } from "zod";
import { m } from "@/lib/i18n/catalogue";

/** Étiquettes libres des contacts (2026-12-14) : règles pures (nom, couleurs) partagées par les actions, les écrans et les tests. */
export const COULEURS_ETIQUETTE = ["BLEU", "ORANGE", "VERT", "ROUGE", "VIOLET", "GRIS"] as const;
export type CouleurEtiquette = (typeof COULEURS_ETIQUETTE)[number];
export const NB_MAX_ETIQUETTES = 50;
export const NB_MAX_ETIQUETTES_PAR_CONTACT = 12;

export const LIBELLES_COULEUR: Record<CouleurEtiquette, string> = {
  BLEU: m("Bleu"),
  ORANGE: m("Orange"),
  VERT: m("Vert"),
  ROUGE: m("Rouge"),
  VIOLET: m("Violet"),
  GRIS: m("Gris"),
};

/** Classes d'une pastille : jetons de la charte (bleu / orange de marque), le reste en nuances neutres. */
export const CLASSES_COULEUR: Record<CouleurEtiquette, string> = {
  BLEU: "bg-marque-bleu-100 text-marque-bleu-900",
  ORANGE: "bg-marque-orange-100 text-marque-orange-700",
  VERT: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  ROUGE: "bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300",
  VIOLET: "bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300",
  GRIS: "bg-muted text-muted-foreground",
};

/** Nom nettoyé : espaces réduits, 1 à 30 caractères. `null` si invalide. */
export function nettoyerNomEtiquette(brut: unknown): string | null {
  const nom = String(brut ?? "").replace(/\s+/g, " ").trim();
  return nom.length >= 1 && nom.length <= 30 ? nom : null;
}

export function couleurValide(valeur: unknown): CouleurEtiquette {
  return z.enum(COULEURS_ETIQUETTE).safeParse(valeur).success ? (valeur as CouleurEtiquette) : "BLEU";
}
