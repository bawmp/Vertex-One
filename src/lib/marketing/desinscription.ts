import { and, eq, isNull } from "drizzle-orm";
import { generateRandomString } from "better-auth/crypto";
import { avecEntreprise, db, type TransactionDrizzle } from "@/db/client";
import { contact, entreprise, interaction, lead, lienDesinscription, relanceProspect } from "@/db/schema";
import { echapperHtml } from "@/lib/email/modeles";
import { urlBase } from "@/lib/client-documents/liens";
import { m } from "@/lib/i18n/catalogue";

/**
 * Désinscription des messages marketing (2026-12-13) : chaque e-mail de masse (campagne) et chaque e-mail de relance automatique porte un lien
 * « Se désinscrire ». Le jeton (32 caractères aléatoires) est l'unique secret de la page publique `/desinscription/[jeton]` ; l'entreprise et la
 * personne viennent de la ligne du lien, jamais du navigateur. Ouvrir le lien ne désinscrit RIEN (les logiciels de sécurité des messageries ouvrent les
 * liens) : la personne doit confirmer sur la page.
 */
export type CiblePublique = { entrepriseId: string; leadId: string | null; contactId: string | null; campagneId: string | null; utiliseLe: Date | null };

export function urlDesinscription(jeton: string): string {
  return `${urlBase()}/desinscription/${jeton}`;
}

export const JETON_VALIDE = /^[A-Za-z0-9]{32}$/;

/** Le lien d'une personne (et d'une campagne, le cas échéant), créé au premier besoin et réutilisé ensuite. À appeler dans `avecEntreprise()`. */
export async function obtenirOuCreerLienDesinscription(
  tx: TransactionDrizzle,
  entrepriseId: string,
  cible: { leadId: string; contactId?: undefined; campagneId?: string | null } | { contactId: string; leadId?: undefined; campagneId?: string | null },
): Promise<string> {
  const campagneId = cible.campagneId ?? null;
  const personne = cible.leadId ? eq(lienDesinscription.leadId, cible.leadId) : eq(lienDesinscription.contactId, cible.contactId!);
  const campagne = campagneId ? eq(lienDesinscription.campagneId, campagneId) : isNull(lienDesinscription.campagneId);
  const [existant] = await tx.select({ jeton: lienDesinscription.jeton }).from(lienDesinscription).where(and(eq(lienDesinscription.entrepriseId, entrepriseId), personne, campagne));
  if (existant) return existant.jeton;
  const jeton = generateRandomString(32, "a-z", "A-Z", "0-9");
  await tx.insert(lienDesinscription).values({ entrepriseId, jeton, leadId: cible.leadId ?? null, contactId: cible.contactId ?? null, campagneId });
  return jeton;
}

/** Retrouve la ligne du lien sans session (lecture anonyme autorisée par la policy dédiée). N'expose que des identifiants. */
export async function trouverLienDesinscription(jeton: string): Promise<CiblePublique | null> {
  if (!JETON_VALIDE.test(jeton)) return null;
  const [ligne] = await db
    .select({ entrepriseId: lienDesinscription.entrepriseId, leadId: lienDesinscription.leadId, contactId: lienDesinscription.contactId, campagneId: lienDesinscription.campagneId, utiliseLe: lienDesinscription.utiliseLe })
    .from(lienDesinscription)
    .where(eq(lienDesinscription.jeton, jeton));
  return ligne ?? null;
}

/** Nom de l'entreprise à afficher sur la page publique (lu avec l'entreprise du lien, jamais une valeur du navigateur). */
export async function nomEntreprisePublic(entrepriseId: string): Promise<string> {
  return avecEntreprise(entrepriseId, async (tx) => (await tx.select({ nom: entreprise.nom }).from(entreprise).where(eq(entreprise.id, entrepriseId)))[0]?.nom ?? "");
}

const NOTE_DESINSCRIT = m("La personne s'est désinscrite des messages marketing (lien de désinscription). Elle ne recevra plus de campagnes ni de relances automatiques.");
const NOTE_REABONNE = m("La personne s'est réabonnée aux messages marketing.");

/**
 * Désinscrit la personne du lien : pose la date de désinscription, arrête la séquence de relances d'un prospect, note l'événement dans son
 * historique et marque le lien comme utilisé. Idempotent : une seconde confirmation ne change rien.
 */
export async function desinscrire(jeton: string): Promise<{ ok: true; nomEntreprise: string } | { ok: false }> {
  const cible = await trouverLienDesinscription(jeton);
  if (!cible) return { ok: false };
  await avecEntreprise(cible.entrepriseId, async (tx) => {
    const maintenant = new Date();
    if (cible.leadId) {
      const [ligne] = await tx.select({ id: lead.id, desinscritLe: lead.marketingDesinscritLe }).from(lead).where(and(eq(lead.id, cible.leadId), eq(lead.entrepriseId, cible.entrepriseId)));
      if (ligne && !ligne.desinscritLe) {
        await tx.update(lead).set({ marketingDesinscritLe: maintenant, sequenceArreteeLe: maintenant, sequenceArretMotif: "desinscrit", bienvenueArreteeLe: maintenant, bienvenueArretMotif: "desinscrit" }).where(eq(lead.id, ligne.id));
        await tx.insert(relanceProspect).values({ entrepriseId: cible.entrepriseId, leadId: ligne.id, canal: "note", contenu: NOTE_DESINSCRIT, auteurId: null, automatique: true });
      }
    } else if (cible.contactId) {
      const [ligne] = await tx.select({ id: contact.id, desinscritLe: contact.marketingDesinscritLe }).from(contact).where(and(eq(contact.id, cible.contactId), eq(contact.entrepriseId, cible.entrepriseId)));
      if (ligne && !ligne.desinscritLe) {
        await tx.update(contact).set({ marketingDesinscritLe: maintenant }).where(eq(contact.id, ligne.id));
        await tx.insert(interaction).values({ entrepriseId: cible.entrepriseId, contactId: ligne.id, type: "note", contenu: NOTE_DESINSCRIT, auteurId: null });
      }
    }
    await tx.update(lienDesinscription).set({ utiliseLe: maintenant }).where(and(eq(lienDesinscription.jeton, jeton), isNull(lienDesinscription.utiliseLe)));
  });
  return { ok: true, nomEntreprise: await nomEntreprisePublic(cible.entrepriseId) };
}

/** Annule une désinscription faite par erreur (la page publique propose « Me réabonner »). */
export async function reabonner(jeton: string): Promise<{ ok: boolean }> {
  const cible = await trouverLienDesinscription(jeton);
  if (!cible) return { ok: false };
  await avecEntreprise(cible.entrepriseId, async (tx) => {
    if (cible.leadId) {
      const [ligne] = await tx.select({ id: lead.id, desinscritLe: lead.marketingDesinscritLe }).from(lead).where(and(eq(lead.id, cible.leadId), eq(lead.entrepriseId, cible.entrepriseId)));
      if (ligne?.desinscritLe) {
        // La séquence de relances n'est PAS relancée toute seule : un réabonnement n'est pas une nouvelle demande de relance.
        await tx.update(lead).set({ marketingDesinscritLe: null }).where(eq(lead.id, ligne.id));
        await tx.insert(relanceProspect).values({ entrepriseId: cible.entrepriseId, leadId: ligne.id, canal: "note", contenu: NOTE_REABONNE, auteurId: null, automatique: true });
      }
    } else if (cible.contactId) {
      const [ligne] = await tx.select({ id: contact.id, desinscritLe: contact.marketingDesinscritLe }).from(contact).where(and(eq(contact.id, cible.contactId), eq(contact.entrepriseId, cible.entrepriseId)));
      if (ligne?.desinscritLe) {
        await tx.update(contact).set({ marketingDesinscritLe: null }).where(eq(contact.id, ligne.id));
        await tx.insert(interaction).values({ entrepriseId: cible.entrepriseId, contactId: ligne.id, type: "note", contenu: NOTE_REABONNE, auteurId: null });
      }
    }
    await tx.update(lienDesinscription).set({ utiliseLe: null }).where(eq(lienDesinscription.jeton, jeton));
  });
  return { ok: true };
}

/** Pied de page HTML d'un e-mail de masse : pourquoi la personne le reçoit et le lien pour s'en défaire. */
export function piedDesinscriptionHtml(url: string, libelles: { pourquoi: string; lien: string }): string {
  return `<p style="margin-top:24px;font-size:12px;color:#6b7280">${echapperHtml(libelles.pourquoi)} <a href="${echapperHtml(url)}" style="color:#6b7280">${echapperHtml(libelles.lien)}</a></p>`;
}
