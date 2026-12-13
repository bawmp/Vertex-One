"use server";

import { z } from "zod";
import { eq, and } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { avecEntreprise } from "@/db/client";
import { compteClient, contact, interaction, contactChampValeur } from "@/db/schema";
import { listerChampsPersonnalisesContact } from "@/lib/actions/champ-personnalise-contact";
import { recupererUtilisateurConnecte } from "@/lib/session";
import { peut } from "@/lib/permissions";
import { genererLienVisio } from "@/lib/marketing/visio";
import { adresseEspaceClientSure } from "@/lib/client-documents/espace-client";
import { idsVisibles } from "@/lib/portee";
import { getT } from "@/lib/i18n/langue";
import { m } from "@/lib/i18n/catalogue";

const schemaContact = z.object({
  nom: z.string().trim().min(2, m("Le nom est trop court.")),
  compteId: z.string().trim().optional(),
  fonction: z.string().trim().optional(),
  telephone: z.string().trim().min(6, m("Numéro de téléphone invalide.")),
  email: z.email().optional().or(z.literal("")),
  notes: z.string().trim().optional(),
});

export type EtatContact = { erreur?: string } | null;

/**
 * Création directe d'un Contact, sans passer par un Lead — pour un client
 * déjà connu (docs de référence Zoho CRM : les Contacts peuvent aussi être
 * créés directement, pas uniquement par conversion).
 */
export async function creerContact(_etat: EtatContact, formData: FormData): Promise<EtatContact> {
  const t = await getT();
  const utilisateurConnecte = await recupererUtilisateurConnecte();
  if (!utilisateurConnecte) redirect("/connexion");
  if (!peut(utilisateurConnecte, "CRM", "CREER")) {
    return { erreur: t("Vous n'avez pas le droit de créer un contact.") };
  }

  const analyse = schemaContact.safeParse({
    nom: formData.get("nom"),
    compteId: formData.get("compteId") || undefined,
    fonction: formData.get("fonction") || undefined,
    telephone: formData.get("telephone"),
    email: formData.get("email") || "",
    notes: formData.get("notes") || undefined,
  });
  if (!analyse.success) {
    return { erreur: t(analyse.error.issues[0]?.message ?? m("Formulaire invalide.")) };
  }
  const { nom, compteId, fonction, telephone, email, notes } = analyse.data;

  let nouveauContactId = "";
  const erreurChampPersonnalise = await avecEntreprise(utilisateurConnecte.entrepriseId, async (tx) => {
    const champs = await listerChampsPersonnalisesContact(utilisateurConnecte.entrepriseId, tx);
    const valeurs: { champId: string; valeur: string }[] = [];
    for (const champ of champs) {
      const brut = formData.get(`champ_${champ.id}`);
      const valeur = typeof brut === "string" ? brut.trim() : "";
      if (!valeur) {
        if (champ.obligatoire) return t('Le champ "{libelle}" est obligatoire.', { libelle: champ.libelle });
        continue;
      }
      valeurs.push({ champId: champ.id, valeur: champ.type === "CASE_A_COCHER" ? "oui" : valeur });
    }

    const [cree] = await tx
      .insert(contact)
      .values({
        entrepriseId: utilisateurConnecte.entrepriseId,
        nom,
        compteId: compteId || undefined,
        fonction,
        telephone,
        email: email || undefined,
        notes,
        assigneAId: utilisateurConnecte.utilisateurId,
      })
      .returning({ id: contact.id });

    if (valeurs.length > 0) {
      await tx.insert(contactChampValeur).values(valeurs.map((v) => ({ entrepriseId: utilisateurConnecte.entrepriseId, contactId: cree.id, champId: v.champId, valeur: v.valeur })));
    }
    nouveauContactId = cree.id;
    return null;
  });
  if (erreurChampPersonnalise) return { erreur: erreurChampPersonnalise };

  revalidatePath("/app/contacts");
  redirect(`/app/contacts/${nouveauContactId}`);
}

const schemaModificationContact = z.object({
  nom: z.string().trim().min(2, m("Le nom est trop court.")),
  compteId: z.string().trim().optional(),
  fonction: z.string().trim().optional(),
  telephone: z.string().trim().min(6, m("Numéro de téléphone invalide.")),
  email: z.email(m("Adresse email invalide.")).optional().or(z.literal("")),
});

/**
 * Modifie les informations d'un Contact déjà enregistré (nom, société, fonction, téléphone, email). Droit MODIFIER sur le
 * CRM et portée vérifiés côté serveur (un contact hors de sa portée est « introuvable », jamais modifiable en connaissant
 * son identifiant) ; la société choisie est relue dans l'entreprise de la session (jamais une valeur du navigateur prise
 * telle quelle). Les notes, les champs personnalisés et l'espace client gardent leurs propres éditeurs.
 */
export async function modifierContact(contactId: string, _etat: EtatContact, formData: FormData): Promise<EtatContact> {
  const t = await getT();
  const utilisateurConnecte = await recupererUtilisateurConnecte();
  if (!utilisateurConnecte) redirect("/connexion");
  if (!peut(utilisateurConnecte, "CRM", "MODIFIER")) {
    return { erreur: t("Vous n'avez pas le droit de modifier ce contact.") };
  }

  const analyse = schemaModificationContact.safeParse({
    nom: formData.get("nom"),
    compteId: formData.get("compteId") || undefined,
    fonction: formData.get("fonction") || undefined,
    telephone: formData.get("telephone"),
    email: formData.get("email") || "",
  });
  if (!analyse.success) {
    return { erreur: t(analyse.error.issues[0]?.message ?? m("Formulaire invalide.")) };
  }
  const { nom, compteId, fonction, telephone, email } = analyse.data;

  const erreur = await avecEntreprise(utilisateurConnecte.entrepriseId, async (tx) => {
    const visibles = await idsVisibles(tx, utilisateurConnecte, "CRM");
    const [existant] = await tx.select({ assigneAId: contact.assigneAId }).from(contact).where(and(eq(contact.id, contactId), eq(contact.entrepriseId, utilisateurConnecte.entrepriseId)));
    if (!existant || (visibles !== "TOUT" && !visibles.includes(existant.assigneAId))) return t("Contact introuvable.");

    if (compteId) {
      const [leCompte] = await tx.select({ id: compteClient.id }).from(compteClient).where(and(eq(compteClient.id, compteId), eq(compteClient.entrepriseId, utilisateurConnecte.entrepriseId)));
      if (!leCompte) return t("Société introuvable.");
    }

    await tx
      .update(contact)
      .set({ nom, compteId: compteId || null, fonction: fonction || null, telephone, email: email || null })
      .where(and(eq(contact.id, contactId), eq(contact.entrepriseId, utilisateurConnecte.entrepriseId)));
    return null;
  });
  if (erreur) return { erreur };

  revalidatePath("/app/contacts");
  revalidatePath(`/app/contacts/${contactId}`);
  redirect(`/app/contacts/${contactId}`);
}

const schemaInteraction = z.object({
  contactId: z.string(),
  type: z.enum(["appel", "whatsapp", "email", "rendez-vous", "note"]),
  contenu: z.string().trim().min(1, m("Le contenu ne peut pas être vide.")),
});

export type EtatInteraction = { erreur?: string } | null;

export async function ajouterInteraction(_etat: EtatInteraction, formData: FormData): Promise<EtatInteraction> {
  const t = await getT();
  const utilisateurConnecte = await recupererUtilisateurConnecte();
  if (!utilisateurConnecte) redirect("/connexion");
  if (!peut(utilisateurConnecte, "CRM", "MODIFIER")) {
    return { erreur: t("Vous n'avez pas le droit d'ajouter une interaction.") };
  }

  const analyse = schemaInteraction.safeParse({
    contactId: formData.get("contactId"),
    type: formData.get("type"),
    contenu: formData.get("contenu"),
  });
  if (!analyse.success) {
    return { erreur: t(analyse.error.issues[0]?.message ?? m("Formulaire invalide.")) };
  }
  const { contactId, type, contenu } = analyse.data;

  await avecEntreprise(utilisateurConnecte.entrepriseId, (tx) =>
    tx.insert(interaction).values({ entrepriseId: utilisateurConnecte.entrepriseId, contactId, type, contenu, auteurId: utilisateurConnecte.utilisateurId })
  );

  revalidatePath(`/app/contacts/${contactId}`);
  return null;
}

/**
 * Docs/palier-6-*, section 4 — génère un lien Jitsi et l'enregistre
 * directement comme une Interaction de type "rendez-vous".
 */
export async function genererEtEnregistrerLienVisio(contactId: string) {
  const utilisateurConnecte = await recupererUtilisateurConnecte();
  if (!utilisateurConnecte) redirect("/connexion");
  if (!peut(utilisateurConnecte, "CRM", "MODIFIER")) return;

  const lien = genererLienVisio(utilisateurConnecte.entrepriseId, contactId);

  await avecEntreprise(utilisateurConnecte.entrepriseId, (tx) =>
    tx.insert(interaction).values({ entrepriseId: utilisateurConnecte.entrepriseId, contactId, type: "rendez-vous", contenu: lien, auteurId: utilisateurConnecte.utilisateurId })
  );

  revalidatePath(`/app/contacts/${contactId}`);
}

/**
 * Adresse de l'espace où le client suit sa procédure (page vers laquelle il est renvoyé à la fin de son parcours). Droit de modifier
 * le CRM + contact dans la portée de l'utilisateur ; l'adresse est revalidée côté serveur (https uniquement) : jamais une valeur
 * dangereuse, puisque le client y est redirigé. Vide : l'adresse est retirée.
 */
export async function definirEspaceClientContact(contactId: string, adresse: string): Promise<{ erreur?: string } | null> {
  const t = await getT();
  const utilisateurConnecte = await recupererUtilisateurConnecte();
  if (!utilisateurConnecte) redirect("/connexion");
  if (!peut(utilisateurConnecte, "CRM", "MODIFIER")) return { erreur: t("Vous n'avez pas le droit de modifier ce contact.") };

  const brute = adresse.trim();
  const sure = brute ? adresseEspaceClientSure(brute) : null;
  if (brute && !sure) return { erreur: t("L'adresse doit être une adresse https valide (ex. https://monsite.com/suivi/…).") };

  const trouve = await avecEntreprise(utilisateurConnecte.entrepriseId, async (tx) => {
    const visibles = await idsVisibles(tx, utilisateurConnecte, "CRM");
    const [c] = await tx.select({ assigneAId: contact.assigneAId }).from(contact).where(and(eq(contact.id, contactId), eq(contact.entrepriseId, utilisateurConnecte.entrepriseId)));
    if (!c || (visibles !== "TOUT" && !visibles.includes(c.assigneAId))) return false;
    await tx.update(contact).set({ espaceClientUrl: sure }).where(and(eq(contact.id, contactId), eq(contact.entrepriseId, utilisateurConnecte.entrepriseId)));
    return true;
  });
  if (!trouve) return { erreur: t("Contact introuvable.") };

  revalidatePath(`/app/contacts/${contactId}`);
  return null;
}

export async function modifierNotesContact(contactId: string, notes: string) {
  const utilisateurConnecte = await recupererUtilisateurConnecte();
  if (!utilisateurConnecte) redirect("/connexion");
  if (!peut(utilisateurConnecte, "CRM", "MODIFIER")) return;

  await avecEntreprise(utilisateurConnecte.entrepriseId, (tx) => tx.update(contact).set({ notes: notes || null }).where(eq(contact.id, contactId)));

  revalidatePath(`/app/contacts/${contactId}`);
}

/**
 * Remplace les valeurs des champs personnalisés d'un Contact — upsert sur
 * (contactId, champId) (contrainte unique, voir schema.ts), et supprime la
 * ligne d'un champ vidé plutôt que d'y laisser une valeur vide.
 */
export async function modifierValeursChampsPersonnalisesContact(contactId: string, _etat: EtatContact, formData: FormData): Promise<EtatContact> {
  const t = await getT();
  const utilisateurConnecte = await recupererUtilisateurConnecte();
  if (!utilisateurConnecte) redirect("/connexion");
  if (!peut(utilisateurConnecte, "CRM", "MODIFIER")) {
    return { erreur: t("Vous n'avez pas le droit de modifier ce contact.") };
  }

  const erreur = await avecEntreprise(utilisateurConnecte.entrepriseId, async (tx) => {
    const champs = await listerChampsPersonnalisesContact(utilisateurConnecte.entrepriseId, tx);
    for (const champ of champs) {
      const brut = formData.get(`champ_${champ.id}`);
      const valeur = typeof brut === "string" ? brut.trim() : "";
      if (!valeur) {
        if (champ.obligatoire) return t('Le champ "{libelle}" est obligatoire.', { libelle: champ.libelle });
        await tx.delete(contactChampValeur).where(and(eq(contactChampValeur.contactId, contactId), eq(contactChampValeur.champId, champ.id)));
        continue;
      }
      await tx
        .insert(contactChampValeur)
        .values({ entrepriseId: utilisateurConnecte.entrepriseId, contactId, champId: champ.id, valeur: champ.type === "CASE_A_COCHER" ? "oui" : valeur })
        .onConflictDoUpdate({ target: [contactChampValeur.contactId, contactChampValeur.champId], set: { valeur: champ.type === "CASE_A_COCHER" ? "oui" : valeur } });
    }
    return null;
  });
  if (erreur) return { erreur };

  revalidatePath(`/app/contacts/${contactId}`);
  return null;
}

/**
 * Désinscription des messages marketing, posée ou levée À LA MAIN (2026-12-13) : par exemple quand un contact répond « STOP » sur WhatsApp. Droit de
 * modifier le CRM + contact dans la portée de la personne ; un contact désinscrit est ignoré par les campagnes. Le geste est noté dans son historique.
 */
export async function definirDesinscriptionMarketingContact(contactId: string, desinscrit: boolean): Promise<{ erreur?: string; ok?: boolean }> {
  const t = await getT();
  const utilisateurConnecte = await recupererUtilisateurConnecte();
  if (!utilisateurConnecte) redirect("/connexion");
  if (!peut(utilisateurConnecte, "CRM", "MODIFIER")) return { erreur: t("Vous n'avez pas le droit de modifier ce contact.") };

  const trouve = await avecEntreprise(utilisateurConnecte.entrepriseId, async (tx) => {
    const visibles = await idsVisibles(tx, utilisateurConnecte, "CRM");
    const [c] = await tx.select({ assigneAId: contact.assigneAId }).from(contact).where(and(eq(contact.id, contactId), eq(contact.entrepriseId, utilisateurConnecte.entrepriseId)));
    if (!c || (visibles !== "TOUT" && !visibles.includes(c.assigneAId))) return false;
    await tx.update(contact).set({ marketingDesinscritLe: desinscrit ? new Date() : null }).where(and(eq(contact.id, contactId), eq(contact.entrepriseId, utilisateurConnecte.entrepriseId)));
    await tx.insert(interaction).values({
      entrepriseId: utilisateurConnecte.entrepriseId,
      contactId,
      type: "note",
      contenu: desinscrit ? "Désinscrit des messages marketing (marqué à la main par l'équipe)." : "Réabonné aux messages marketing (levé à la main par l'équipe).",
      auteurId: utilisateurConnecte.utilisateurId,
    });
    return true;
  });
  if (!trouve) return { erreur: t("Contact introuvable.") };

  revalidatePath(`/app/contacts/${contactId}`);
  return { ok: true };
}

/**
 * Accord de recevoir des messages marketing d'un contact (2026-12-14) : l'équipe enregistre (ou retire) l'accord donné par la personne (à l'oral, par écrit…).
 * Les campagnes « seulement ceux qui ont donné leur accord » écartent les autres. Modifier le CRM + contact dans la portée ; le geste est noté.
 */
export async function definirConsentementMarketingContact(contactId: string, accord: boolean): Promise<{ erreur?: string; ok?: boolean }> {
  const t = await getT();
  const utilisateurConnecte = await recupererUtilisateurConnecte();
  if (!utilisateurConnecte) redirect("/connexion");
  if (!peut(utilisateurConnecte, "CRM", "MODIFIER")) return { erreur: t("Vous n'avez pas le droit de modifier ce contact.") };

  const trouve = await avecEntreprise(utilisateurConnecte.entrepriseId, async (tx) => {
    const visibles = await idsVisibles(tx, utilisateurConnecte, "CRM");
    const [c] = await tx.select({ assigneAId: contact.assigneAId }).from(contact).where(and(eq(contact.id, contactId), eq(contact.entrepriseId, utilisateurConnecte.entrepriseId)));
    if (!c || (visibles !== "TOUT" && !visibles.includes(c.assigneAId))) return false;
    await tx.update(contact).set({ consentementMarketingLe: accord ? new Date() : null }).where(and(eq(contact.id, contactId), eq(contact.entrepriseId, utilisateurConnecte.entrepriseId)));
    await tx.insert(interaction).values({
      entrepriseId: utilisateurConnecte.entrepriseId,
      contactId,
      type: "note",
      contenu: accord ? "Accord de recevoir des messages marketing enregistré par l'équipe." : "Accord de recevoir des messages marketing retiré par l'équipe.",
      auteurId: utilisateurConnecte.utilisateurId,
    });
    return true;
  });
  if (!trouve) return { erreur: t("Contact introuvable.") };

  revalidatePath(`/app/contacts/${contactId}`);
  return { ok: true };
}
