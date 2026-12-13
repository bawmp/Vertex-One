"use server";

import { revalidatePath } from "next/cache";
import { desinscrire, JETON_VALIDE, reabonner } from "@/lib/marketing/desinscription";

/**
 * Actions de la page publique « Se désinscrire » (2026-12-13). Aucune session : le jeton du lien est l'unique autorisation, l'entreprise et la personne
 * viennent de la ligne du lien (voir `trouverLienDesinscription`), jamais d'une valeur du navigateur. Un jeton mal formé ne fait rien.
 */
export async function confirmerDesinscription(formData: FormData): Promise<void> {
  const jeton = String(formData.get("jeton") ?? "");
  if (!JETON_VALIDE.test(jeton)) return;
  await desinscrire(jeton);
  revalidatePath(`/desinscription/${jeton}`);
}

export async function annulerDesinscription(formData: FormData): Promise<void> {
  const jeton = String(formData.get("jeton") ?? "");
  if (!JETON_VALIDE.test(jeton)) return;
  await reabonner(jeton);
  revalidatePath(`/desinscription/${jeton}`);
}
