import { and, eq, sql } from "drizzle-orm";
import { avecEntreprise, db } from "@/db/client";
import { contact, emailEnvoye, evenementEmail, interaction, suiviEmailResend } from "@/db/schema";
import { lienCliqueNettoye, typeEvenementEmail } from "@/lib/email/suivi-resend";

/**
 * Enregistre un événement Resend déjà authentifié (signature vérifiée par l'appelant). L'entreprise est retrouvée par l'identifiant de l'e-mail chez Resend
 * (lecture anonyme dédiée, sur le modèle de `lien_desinscription`), puis tout s'écrit via `avecEntreprise(entrepriseId du suivi)`. Idempotent : Resend
 * réessaie ses envois, un même événement (même identifiant) n'est jamais compté deux fois.
 */
export async function enregistrerEvenementResend(params: { evenementId: string; type: unknown; resendId: unknown; lien?: unknown }): Promise<"enregistre" | "doublon" | "ignore"> {
  const type = typeEvenementEmail(params.type);
  if (!type || typeof params.resendId !== "string" || params.resendId.length === 0) return "ignore";

  const [suivi] = await db.select().from(suiviEmailResend).where(eq(suiviEmailResend.resendId, params.resendId));
  if (!suivi) return "ignore";

  return avecEntreprise(suivi.entrepriseId, async (tx) => {
    const inseres = await tx
      .insert(evenementEmail)
      .values({
        entrepriseId: suivi.entrepriseId,
        emailEnvoyeId: suivi.emailEnvoyeId,
        campagneId: suivi.campagneId,
        type,
        lien: type === "CLIC" ? lienCliqueNettoye(params.lien) : null,
        evenementResendId: params.evenementId,
      })
      .onConflictDoNothing()
      .returning({ id: evenementEmail.id });
    if (inseres.length === 0) return "doublon" as const;

    // Une plainte (« indésirable ») vaut désinscription : la personne ne reçoit plus aucun message marketing.
    if (type === "PLAINTE") {
      const [mail] = await tx.select({ contactId: emailEnvoye.contactId }).from(emailEnvoye).where(and(eq(emailEnvoye.id, suivi.emailEnvoyeId), eq(emailEnvoye.entrepriseId, suivi.entrepriseId)));
      if (mail?.contactId) {
        const mises = await tx
          .update(contact)
          .set({ marketingDesinscritLe: sql`now()` })
          .where(and(eq(contact.id, mail.contactId), eq(contact.entrepriseId, suivi.entrepriseId), sql`${contact.marketingDesinscritLe} is null`))
          .returning({ id: contact.id });
        if (mises.length > 0) {
          await tx.insert(interaction).values({ entrepriseId: suivi.entrepriseId, contactId: mail.contactId, type: "note", contenu: "La personne a signalé un e-mail comme indésirable : elle est désinscrite des messages marketing.", auteurId: null });
        }
      }
    }
    return "enregistre" as const;
  });
}
