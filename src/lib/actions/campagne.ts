"use server";

import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { avecEntreprise } from "@/db/client";
import { entreprise, campagne, etiquette } from "@/db/schema";
import { recupererUtilisateurConnecte } from "@/lib/session";
import { peut } from "@/lib/permissions";
import { disponibleAddon } from "@/lib/plans";
import { resoudreSegment, type Segment } from "@/lib/marketing/segments";
import { envoyerEmail } from "@/lib/email/client";
import { enteteLogoEmail } from "@/lib/email/logo";
import { envoyerWhatsApp } from "@/lib/whatsapp/client";
import { obtenirOuCreerLienDesinscription, piedDesinscriptionHtml, urlDesinscription } from "@/lib/marketing/desinscription";
import { getT } from "@/lib/i18n/langue";
import { journaliserEmailEnvoye } from "@/lib/crm/journaliser-email";

const schemaCampagne = z.object({
  nom: z.string().trim().min(2, "Le nom est requis."),
  canal: z.enum(["EMAIL", "WHATSAPP"]),
  contenu: z.string().trim().min(1, "Le contenu ne peut pas être vide."),
  segmentType: z.enum(["statut", "sansProjetDepuisJours", "etiquette"]),
  segmentValeur: z.string().trim().min(1, "Précisez le critère du segment."),
});

export type EtatCampagne = { erreur?: string } | null;

export async function creerCampagne(_etat: EtatCampagne, formData: FormData): Promise<EtatCampagne> {
  const utilisateurConnecte = await recupererUtilisateurConnecte();
  if (!utilisateurConnecte) redirect("/connexion");
  if (!peut(utilisateurConnecte, "MARKETING", "CREER")) {
    return { erreur: "Vous n'avez pas le droit de créer une campagne." };
  }

  const analyse = schemaCampagne.safeParse({
    nom: formData.get("nom"),
    canal: formData.get("canal"),
    contenu: formData.get("contenu"),
    segmentType: formData.get("segmentType"),
    segmentValeur: formData.get("segmentValeur"),
  });
  if (!analyse.success) {
    return { erreur: analyse.error.issues[0]?.message ?? "Formulaire invalide." };
  }
  const { nom, canal, contenu, segmentType, segmentValeur } = analyse.data;

  const segment: Segment =
    segmentType === "statut" ? { statut: segmentValeur } : segmentType === "etiquette" ? { etiquetteId: segmentValeur } : { sansProjetDepuisJours: Number(segmentValeur) || 0 };
  const consentementRequis = formData.get("consentementRequis") === "on";

  const resultat = await avecEntreprise(utilisateurConnecte.entrepriseId, async (tx) => {
    const [monEntreprise] = await tx.select().from(entreprise).where(eq(entreprise.id, utilisateurConnecte.entrepriseId));
    if (!(await disponibleAddon(tx, monEntreprise, "MARKETING"))) {
      return { erreur: "Le module Marketing n'est pas activé pour votre entreprise." };
    }

    if (segment.etiquetteId) {
      // L'étiquette est relue : celle d'une autre entreprise n'est jamais acceptée.
      const [e] = await tx.select({ id: etiquette.id }).from(etiquette).where(and(eq(etiquette.id, segment.etiquetteId), eq(etiquette.entrepriseId, utilisateurConnecte.entrepriseId)));
      if (!e) return { erreur: "Étiquette introuvable." };
    }
    await tx.insert(campagne).values({ entrepriseId: utilisateurConnecte.entrepriseId, nom, canal, contenu, segment, consentementRequis, creeParId: utilisateurConnecte.utilisateurId });
    return null;
  });

  if (resultat?.erreur) return resultat;

  revalidatePath("/app/marketing");
  return null;
}

export type EtatEnvoiCampagne = { erreur?: string; succes?: string } | null;

/**
 * Envoie réellement à chaque contact résolu par le segment — email via
 * Resend (déjà en place depuis le Palier 1), WhatsApp via
 * src/lib/whatsapp/client.ts (Palier 6, stub documenté tant que non
 * configuré). Marque la campagne ENVOYEE même si certains envois
 * individuels échouent — même principe que la relance de facture : l'échec
 * d'un canal externe non configuré n'est pas une erreur applicative.
 */
export async function envoyerCampagne(campagneId: string): Promise<EtatEnvoiCampagne> {
  const t = await getT();
  const utilisateurConnecte = await recupererUtilisateurConnecte();
  if (!utilisateurConnecte) redirect("/connexion");
  if (!peut(utilisateurConnecte, "MARKETING", "MODIFIER")) {
    return { erreur: "Vous n'avez pas le droit d'envoyer cette campagne." };
  }

  const resultat = await avecEntreprise(utilisateurConnecte.entrepriseId, async (tx) => {
    const [laCampagne] = await tx.select().from(campagne).where(eq(campagne.id, campagneId));
    if (!laCampagne) return { erreur: "Campagne introuvable." };
    if (laCampagne.statut === "ENVOYEE") return { erreur: "Cette campagne a déjà été envoyée." };

    const tousLesContacts = await resoudreSegment(tx, utilisateurConnecte.entrepriseId, laCampagne.segment);
    if (tousLesContacts.length === 0) {
      return { erreur: "Aucun contact ne correspond à ce segment pour le moment." };
    }
    // Un contact désinscrit des messages marketing n'en reçoit plus aucun : il est écarté et compté (jamais envoyé « au cas où »).
    const nonDesinscrits = tousLesContacts.filter((c) => !c.marketingDesinscritLe);
    const nbIgnoresDesinscrits = tousLesContacts.length - nonDesinscrits.length;
    // « Seulement ceux qui ont donné leur accord » : les contacts sans accord enregistré sont écartés et comptés.
    const contacts = laCampagne.consentementRequis ? nonDesinscrits.filter((c) => c.consentementMarketingLe) : nonDesinscrits;
    const nbSansAccord = nonDesinscrits.length - contacts.length;
    let nbSansAdresse = 0;

    let envoyes = 0;
    const enteteLogo = await enteteLogoEmail(utilisateurConnecte.entrepriseId);
    for (const contact of contacts) {
      if (laCampagne.canal === "EMAIL") {
        if (!contact.email) {
          nbSansAdresse++;
          continue;
        }
        // Chaque e-mail de masse porte SON lien de désinscription (lié à cette campagne, pour compter les désinscriptions qu'elle provoque).
        const jeton = await obtenirOuCreerLienDesinscription(tx, utilisateurConnecte.entrepriseId, { contactId: contact.id, campagneId });
        const url = urlDesinscription(jeton);
        const pied = piedDesinscriptionHtml(url, { pourquoi: t("Vous recevez ce message parce que vous êtes en relation avec nous."), lien: t("Se désinscrire") });
        const html = enteteLogo + `<p>${laCampagne.contenu.replace(/\n/g, "</p><p>")}</p>` + pied;
        const { envoye, id: resendId } = await envoyerEmail({ to: contact.email, subject: laCampagne.nom, html, headers: { "List-Unsubscribe": `<${url}>` } });
        if (envoye) {
          envoyes++;
          await journaliserEmailEnvoye(tx, { entrepriseId: utilisateurConnecte.entrepriseId, contactId: contact.id, auteurId: utilisateurConnecte.utilisateurId, sujet: laCampagne.nom, souche: { destinataire: contact.email, html, type: "CAMPAGNE", campagneId, resendId: resendId ?? null } });
        }
      } else {
        const { envoye } = await envoyerWhatsApp(contact.telephone, `${laCampagne.contenu}\n\n${t("Pour ne plus recevoir nos messages, répondez STOP.")}`);
        if (envoye) envoyes++;
      }
    }

    await tx
      .update(campagne)
      .set({ statut: "ENVOYEE", envoyeeLe: new Date(), nbCibles: tousLesContacts.length, nbEnvoyes: envoyes, nbIgnoresDesinscrits, nbSansAdresse, nbSansAccord })
      .where(eq(campagne.id, campagneId));

    const ignores = (nbIgnoresDesinscrits > 0 ? ` ${nbIgnoresDesinscrits} contact(s) désinscrit(s) ignoré(s).` : "") + (nbSansAccord > 0 ? ` ${nbSansAccord} contact(s) sans accord ignoré(s).` : "");
    return { succes: `Campagne envoyée à ${envoyes}/${contacts.length} contact(s).${ignores}` };
  });

  revalidatePath("/app/marketing");
  return resultat;
}
