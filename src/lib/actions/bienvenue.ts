"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { avecEntreprise } from "@/db/client";
import { entreprise } from "@/db/schema";
import { recupererUtilisateurConnecte } from "@/lib/session";
import { peut } from "@/lib/permissions";
import { BIENVENUE_DELAI_MAX_JOURS, BIENVENUE_PLAFOND_MAX, ecrireDelaisBienvenue, lireDelaisBienvenue } from "@/lib/crm/bienvenue";
import { getT } from "@/lib/i18n/langue";

/**
 * Réglages de la séquence de bienvenue : activer ou non, jours d'envoi après l'arrivée du lead (1 à 5 valeurs croissantes), plafond quotidien. Réservé à qui
 * modifie les paramètres ; chaque valeur est revalidée ici. Désactivée par défaut : elle envoie des e-mails sans que personne ne clique.
 */
export async function definirSequenceBienvenue(valeurs: { active: boolean; delais: string; plafond: number }): Promise<{ erreur?: string; ok?: boolean }> {
  const t = await getT();
  const utilisateurConnecte = await recupererUtilisateurConnecte();
  if (!utilisateurConnecte) redirect("/connexion");
  if (!peut(utilisateurConnecte, "PARAMETRES", "MODIFIER")) return { erreur: t("Seul l'Administrateur peut modifier ce réglage.") };

  const delais = lireDelaisBienvenue(valeurs.delais);
  if (!delais) return { erreur: t("Jours invalides : indiquez de 1 à 5 nombres croissants (de 0 à {max}), par exemple 0, 2, 4, 7, 10.", { max: BIENVENUE_DELAI_MAX_JOURS }) };
  const plafond = Number(valeurs.plafond);
  if (!Number.isInteger(plafond) || plafond < 1 || plafond > BIENVENUE_PLAFOND_MAX) return { erreur: t("Le plafond par jour doit être un nombre entier de 1 à {max}.", { max: BIENVENUE_PLAFOND_MAX }) };

  await avecEntreprise(utilisateurConnecte.entrepriseId, (tx) =>
    tx
      .update(entreprise)
      .set({ sequenceBienvenueActive: valeurs.active === true, sequenceBienvenueDelais: ecrireDelaisBienvenue(delais), sequenceBienvenuePlafond: plafond })
      .where(eq(entreprise.id, utilisateurConnecte.entrepriseId))
  );

  revalidatePath("/app/parametres/bienvenue");
  return { ok: true };
}
