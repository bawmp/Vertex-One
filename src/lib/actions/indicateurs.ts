"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { avecEntreprise } from "@/db/client";
import { recupererUtilisateurConnecte } from "@/lib/session";
import { getT } from "@/lib/i18n/langue";
import { m } from "@/lib/i18n/catalogue";
import { moisValide } from "@/lib/indicateurs/calcul";
import { enregistrerChiffresMois } from "@/lib/indicateurs/lecture";

export type EtatIndicateurs = { erreur?: string; ok?: boolean } | null;

const MAX = 2_000_000_000;
const ERREUR_NOMBRE = m("Saisissez un nombre entier positif (ou laissez la case vide).");

/** Un nombre entier positif, ou nul pour une case vide ; `undefined` si la saisie est invalide. */
function entierOuNul(brut: FormDataEntryValue | null): number | null | undefined {
  const texte = String(brut ?? "").replace(/[\s\u00a0\u202f]/g, "");
  if (texte === "") return null;
  if (!/^\d{1,10}$/.test(texte)) return undefined;
  const n = Number(texte);
  return n <= MAX ? n : undefined;
}

/**
 * Enregistre les deux chiffres que Vertex One ne peut pas deviner (visiteurs ou messages reçus, dépenses de publicité du mois). Réservé à
 * l'Administrateur : ce sont des chiffres de l'entreprise, lus avec ses finances. Le rôle vient de la session, jamais du navigateur.
 */
export async function enregistrerChiffresIndicateurs(_etat: EtatIndicateurs, formData: FormData): Promise<EtatIndicateurs> {
  const t = await getT();
  const u = await recupererUtilisateurConnecte();
  if (!u) redirect("/connexion");
  if (u.role !== "ADMIN") return { erreur: t("Seul un Administrateur peut saisir ces chiffres.") };

  const mois = String(formData.get("mois") ?? "");
  if (!moisValide(mois)) return { erreur: t("Mois invalide.") };
  const visiteurs = entierOuNul(formData.get("visiteurs"));
  const depenses = entierOuNul(formData.get("depensesMarketing"));
  if (visiteurs === undefined || depenses === undefined) return { erreur: t(ERREUR_NOMBRE) };

  await avecEntreprise(u.entrepriseId, (tx) => enregistrerChiffresMois(tx, u.entrepriseId, u.utilisateurId, mois, { visiteurs, depensesMarketing: depenses }));
  revalidatePath("/app/indicateurs");
  return { ok: true };
}
