import type { Task } from "graphile-worker";
import { executerBienvenueEntreprise } from "@/lib/crm/bienvenue-executer";

/** Traite UNE entreprise (voir verifier-bienvenue.ts) via avecEntreprise() : jamais les données d'une autre entreprise. */
const bienvenueEntreprise: Task = async (payload, helpers) => {
  const { entrepriseId } = payload as { entrepriseId: string };
  const r = await executerBienvenueEntreprise(entrepriseId);
  if (r.envoyes > 0 || r.echecs > 0 || r.reportes > 0) {
    helpers.logger.info(`Séquence de bienvenue, entreprise ${entrepriseId} : ${r.envoyes} envoyé(s), ${r.echecs} échec(s), ${r.reportes} reporté(s), ${r.abandonnes} abandonné(s)`);
  }
};

export default bienvenueEntreprise;
