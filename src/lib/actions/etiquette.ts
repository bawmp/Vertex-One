"use server";

import { and, eq, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { avecEntreprise, type TransactionDrizzle } from "@/db/client";
import { contact, contactEtiquette, etiquette } from "@/db/schema";
import { recupererUtilisateurConnecte, type UtilisateurConnecte } from "@/lib/session";
import { peut } from "@/lib/permissions";
import { idsVisibles } from "@/lib/portee";
import { NB_MAX_ETIQUETTES, NB_MAX_ETIQUETTES_PAR_CONTACT, couleurValide, nettoyerNomEtiquette } from "@/lib/contacts/etiquettes";
import { getT } from "@/lib/i18n/langue";

type Resultat = { erreur?: string; ok?: boolean };

/** Le contact est relu avec la portée CRM de la personne connectée : un identifiant reçu du navigateur ne suffit jamais. */
async function contactAccessible(tx: TransactionDrizzle, u: UtilisateurConnecte, contactId: string): Promise<boolean> {
  const visibles = await idsVisibles(tx, u, "CRM");
  const [c] = await tx.select({ assigneAId: contact.assigneAId }).from(contact).where(and(eq(contact.id, contactId), eq(contact.entrepriseId, u.entrepriseId)));
  return !!c && (visibles === "TOUT" || visibles.includes(c.assigneAId));
}

/** Pose une étiquette sur un contact ; la crée au besoin (même nom = même étiquette, sans tenir compte de la casse). */
export async function poserEtiquette(contactId: string, valeurs: { etiquetteId?: string; nom?: string; couleur?: string }): Promise<Resultat> {
  const t = await getT();
  const u = await recupererUtilisateurConnecte();
  if (!u) redirect("/connexion");
  if (!peut(u, "CRM", "MODIFIER")) return { erreur: t("Vous n'avez pas le droit de modifier ce contact.") };

  const resultat = await avecEntreprise(u.entrepriseId, async (tx): Promise<Resultat> => {
    if (!(await contactAccessible(tx, u, contactId))) return { erreur: t("Contact introuvable.") };

    let etiquetteId = valeurs.etiquetteId ?? null;
    if (etiquetteId) {
      const [e] = await tx.select({ id: etiquette.id }).from(etiquette).where(and(eq(etiquette.id, etiquetteId), eq(etiquette.entrepriseId, u.entrepriseId)));
      if (!e) return { erreur: t("Étiquette introuvable.") };
    } else {
      const nom = nettoyerNomEtiquette(valeurs.nom);
      if (!nom) return { erreur: t("Le nom d'une étiquette fait de 1 à 30 caractères.") };
      const [existante] = await tx.select({ id: etiquette.id }).from(etiquette).where(and(eq(etiquette.entrepriseId, u.entrepriseId), sql`lower(${etiquette.nom}) = lower(${nom})`));
      if (existante) {
        etiquetteId = existante.id;
      } else {
        const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(etiquette).where(eq(etiquette.entrepriseId, u.entrepriseId));
        if (n >= NB_MAX_ETIQUETTES) return { erreur: t("Vous avez atteint le maximum de {max} étiquettes.", { max: NB_MAX_ETIQUETTES }) };
        const [nouvelle] = await tx.insert(etiquette).values({ entrepriseId: u.entrepriseId, nom, couleur: couleurValide(valeurs.couleur) }).returning({ id: etiquette.id });
        etiquetteId = nouvelle.id;
      }
    }

    const [{ nb }] = await tx.select({ nb: sql<number>`count(*)::int` }).from(contactEtiquette).where(eq(contactEtiquette.contactId, contactId));
    if (nb >= NB_MAX_ETIQUETTES_PAR_CONTACT) return { erreur: t("Un contact porte au plus {max} étiquettes.", { max: NB_MAX_ETIQUETTES_PAR_CONTACT }) };
    await tx.insert(contactEtiquette).values({ entrepriseId: u.entrepriseId, contactId, etiquetteId }).onConflictDoNothing();
    return { ok: true };
  });

  revalidatePath(`/app/contacts/${contactId}`);
  revalidatePath("/app/contacts");
  return resultat;
}

export async function retirerEtiquette(contactId: string, etiquetteId: string): Promise<Resultat> {
  const t = await getT();
  const u = await recupererUtilisateurConnecte();
  if (!u) redirect("/connexion");
  if (!peut(u, "CRM", "MODIFIER")) return { erreur: t("Vous n'avez pas le droit de modifier ce contact.") };

  const trouve = await avecEntreprise(u.entrepriseId, async (tx) => {
    if (!(await contactAccessible(tx, u, contactId))) return false;
    await tx.delete(contactEtiquette).where(and(eq(contactEtiquette.contactId, contactId), eq(contactEtiquette.etiquetteId, etiquetteId), eq(contactEtiquette.entrepriseId, u.entrepriseId)));
    return true;
  });
  if (!trouve) return { erreur: t("Contact introuvable.") };

  revalidatePath(`/app/contacts/${contactId}`);
  revalidatePath("/app/contacts");
  return { ok: true };
}

/** Supprime une étiquette de l'entreprise (elle disparaît de tous les contacts). Réservé à qui modifie le CRM. */
export async function supprimerEtiquette(etiquetteId: string): Promise<Resultat> {
  const t = await getT();
  const u = await recupererUtilisateurConnecte();
  if (!u) redirect("/connexion");
  if (!peut(u, "CRM", "MODIFIER")) return { erreur: t("Vous n'avez pas le droit de modifier ce contact.") };

  await avecEntreprise(u.entrepriseId, (tx) => tx.delete(etiquette).where(and(eq(etiquette.id, etiquetteId), eq(etiquette.entrepriseId, u.entrepriseId))));
  revalidatePath("/app/contacts");
  return { ok: true };
}
