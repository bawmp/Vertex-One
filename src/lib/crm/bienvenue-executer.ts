import { and, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { avecEntreprise, type TransactionDrizzle } from "@/db/client";
import { entreprise, lead, relanceProspect, utilisateur } from "@/db/schema";
import { traducteur } from "@/lib/i18n/catalogue";
import { envoyerEmailAuProspect } from "@/lib/crm/relance-email";
import { obtenirOuCreerLienDesinscription, urlDesinscription } from "@/lib/marketing/desinscription";
import {
  BIENVENUE_DELAIS_PAR_DEFAUT,
  BIENVENUE_PLAFOND_PAR_DEFAUT,
  PIED_EMAIL_BIENVENUE,
  deciderBienvenue,
  jourPrevuBienvenue,
  lireDelaisBienvenue,
  modeleBienvenue,
} from "@/lib/crm/bienvenue";
import { aujourdhuiDouala } from "@/lib/facturation/promesse-regles";
import type { Langue } from "@/lib/session";

type Configuration = { active: boolean; delais: number[]; plafond: number; nomEntreprise: string };

export async function lireConfigurationBienvenue(tx: TransactionDrizzle, entrepriseId: string): Promise<Configuration | null> {
  const [e] = await tx
    .select({ nom: entreprise.nom, active: entreprise.sequenceBienvenueActive, delais: entreprise.sequenceBienvenueDelais, plafond: entreprise.sequenceBienvenuePlafond })
    .from(entreprise)
    .where(eq(entreprise.id, entrepriseId));
  if (!e) return null;
  return { active: e.active, delais: lireDelaisBienvenue(e.delais) ?? BIENVENUE_DELAIS_PAR_DEFAUT, plafond: e.plafond > 0 ? e.plafond : BIENVENUE_PLAFOND_PAR_DEFAUT, nomEntreprise: e.nom };
}

/** Leads en cours de bienvenue : nouveaux ou contactés, avec accord et adresse, ni désinscrits, ni arrêtés, ni clients. */
export async function candidatsBienvenue(tx: TransactionDrizzle, nbEtapes: number) {
  const lignes = await tx
    .select({
      id: lead.id,
      nom: lead.nom,
      email: lead.email,
      rappelLe: lead.rappelLe,
      statut: lead.statut,
      convertiLe: lead.convertiLe,
      creeLe: lead.creeLe,
      consentementMarketingLe: lead.consentementMarketingLe,
      marketingDesinscritLe: lead.marketingDesinscritLe,
      bienvenueEtape: lead.bienvenueEtape,
      bienvenueArreteeLe: lead.bienvenueArreteeLe,
      derniereRelanceLe: sql<Date | null>`(select max(${relanceProspect.creeLe}) from ${relanceProspect} where ${relanceProspect.leadId} = ${lead.id} and ${relanceProspect.canal} <> 'note' and ${relanceProspect.automatique} = false)`,
      assigneEmail: utilisateur.email,
      assigneLangue: utilisateur.langue,
    })
    .from(lead)
    .leftJoin(utilisateur, and(eq(utilisateur.id, lead.assigneAId), eq(utilisateur.entrepriseId, lead.entrepriseId)))
    .where(
      and(
        inArray(lead.statut, ["NOUVEAU", "CONTACTE"]),
        isNull(lead.convertiLe),
        isNull(lead.bienvenueArreteeLe),
        isNull(lead.marketingDesinscritLe),
        isNotNull(lead.email),
        isNotNull(lead.consentementMarketingLe),
        sql`${lead.bienvenueEtape} < ${nbEtapes}`
      )
    );
  return lignes.map((l) => ({ ...l, email: l.email as string, derniereRelanceLe: l.derniereRelanceLe ? new Date(l.derniereRelanceLe as unknown as string) : null }));
}

export type ApercuBienvenue = { dus: { id: string; nom: string; etape: number; jour: string }[]; aVenir: number; sansAccord: number };

/** Qui recevrait un e-mail de bienvenue à ce passage ? Même décision que l'exécution réelle. */
export async function apercuBienvenue(tx: TransactionDrizzle, entrepriseId: string, maintenant: Date = new Date()): Promise<ApercuBienvenue | null> {
  const config = await lireConfigurationBienvenue(tx, entrepriseId);
  if (!config) return null;
  const candidats = await candidatsBienvenue(tx, config.delais.length);
  const dus: ApercuBienvenue["dus"] = [];
  let aVenir = 0;
  for (const c of candidats) {
    const d = deciderBienvenue(c, config.delais, maintenant);
    if (d.action === "ENVOYER") dus.push({ id: c.id, nom: c.nom, etape: d.etape + 1, jour: jourPrevuBienvenue(c.creeLe, d.etape, config.delais) });
    else if (d.action === "ATTENDRE") aVenir += 1;
  }
  dus.sort((a, b) => a.jour.localeCompare(b.jour));
  const [{ n }] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(lead)
    .where(and(inArray(lead.statut, ["NOUVEAU", "CONTACTE"]), isNull(lead.convertiLe), isNotNull(lead.email), isNull(lead.consentementMarketingLe)));
  return { dus, aVenir, sansAccord: n };
}

export type ResultatBienvenue = { active: boolean; envoyes: number; echecs: number; reportes: number; abandonnes: number };

/**
 * Passage quotidien de la séquence de bienvenue pour UNE entreprise. Mêmes garde-fous que la relance des prospects : rien si désactivée ; plafond
 * quotidien (les plus anciens d'abord) ; le lead est RÉSERVÉ avant l'envoi (l'étape avance d'abord, avec un test de concurrence) ; l'envoi se fait hors
 * de toute transaction ; un échec annule la réservation et n'écrit rien dans l'historique.
 */
export async function executerBienvenueEntreprise(entrepriseId: string, maintenant: Date = new Date()): Promise<ResultatBienvenue> {
  const aujourdhui = aujourdhuiDouala(maintenant);

  const preparation = await avecEntreprise(entrepriseId, async (tx) => {
    const config = await lireConfigurationBienvenue(tx, entrepriseId);
    if (!config || !config.active) return null;
    const recents = await tx
      .select({ creeLe: relanceProspect.creeLe })
      .from(relanceProspect)
      .where(and(eq(relanceProspect.automatique, true), eq(relanceProspect.canal, "email"), gte(relanceProspect.creeLe, new Date(maintenant.getTime() - 36 * 3600 * 1000))));
    const dejaAujourdhui = recents.filter((r) => aujourdhuiDouala(r.creeLe) === aujourdhui).length;

    const candidats = await candidatsBienvenue(tx, config.delais.length);
    const dus: { c: (typeof candidats)[number]; etape: number; jour: string }[] = [];
    const perimes: { id: string; etape: number }[] = [];
    for (const c of candidats) {
      const d = deciderBienvenue(c, config.delais, maintenant);
      if (d.action === "ENVOYER") dus.push({ c, etape: d.etape, jour: jourPrevuBienvenue(c.creeLe, d.etape, config.delais) });
      else if (d.action === "PERIMEE") perimes.push({ id: c.id, etape: d.etape });
    }
    // Un envoi périmé n'est jamais rattrapé : l'étape saute (le lead reprend à la suivante, ou la séquence se termine).
    for (const p of perimes) await tx.update(lead).set({ bienvenueEtape: p.etape + 1 }).where(and(eq(lead.id, p.id), eq(lead.bienvenueEtape, p.etape)));
    dus.sort((a, b) => a.jour.localeCompare(b.jour));
    return { config, dus, places: Math.max(0, config.plafond - dejaAujourdhui), abandonnes: perimes.length };
  });
  if (!preparation) return { active: false, envoyes: 0, echecs: 0, reportes: 0, abandonnes: 0 };

  const { config, dus, places, abandonnes } = preparation;
  let envoyes = 0;
  let echecs = 0;
  for (const { c, etape } of dus.slice(0, places)) {
    const reserve = await avecEntreprise(entrepriseId, async (tx) => {
      const lignes = await tx
        .update(lead)
        .set({ bienvenueEtape: etape + 1, bienvenueDerniereLe: maintenant })
        .where(
          and(
            eq(lead.id, c.id),
            eq(lead.bienvenueEtape, etape),
            isNull(lead.bienvenueArreteeLe),
            isNull(lead.marketingDesinscritLe),
            isNull(lead.convertiLe),
            isNotNull(lead.consentementMarketingLe),
            inArray(lead.statut, ["NOUVEAU", "CONTACTE"])
          )
        )
        .returning({ id: lead.id });
      if (lignes.length !== 1) return null;
      return obtenirOuCreerLienDesinscription(tx, entrepriseId, { leadId: c.id });
    });
    if (!reserve) continue;

    const t = traducteur((c.assigneLangue as Langue | null) ?? undefined);
    const mo = modeleBienvenue(etape);
    const valeurs = { nom: c.nom, entreprise: config.nomEntreprise };
    const resultat = await envoyerEmailAuProspect({
      entrepriseId,
      leadId: c.id,
      rappelLe: c.rappelLe,
      destinataire: c.email,
      objet: t(mo.objet, valeurs),
      message: t(mo.message, valeurs),
      auteurId: null,
      automatique: true,
      expediteur: { nomExpediteur: config.nomEntreprise, ...(c.assigneEmail ? { replyTo: c.assigneEmail } : {}) },
      pied: t(PIED_EMAIL_BIENVENUE),
      lienDesinscription: { url: urlDesinscription(reserve), libelle: t("Se désinscrire en un clic") },
    }).catch((erreur: unknown) => ({ envoye: false, erreur: erreur instanceof Error ? erreur.message : "erreur inconnue" }));

    if (resultat.envoye) {
      envoyes += 1;
    } else {
      echecs += 1;
      await avecEntreprise(entrepriseId, (tx) => tx.update(lead).set({ bienvenueEtape: etape }).where(and(eq(lead.id, c.id), eq(lead.bienvenueEtape, etape + 1))));
    }
  }
  return { active: true, envoyes, echecs, reportes: Math.max(0, dus.length - places), abandonnes };
}
