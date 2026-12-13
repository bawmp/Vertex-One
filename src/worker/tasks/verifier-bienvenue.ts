import type { Task } from "graphile-worker";
import { db } from "@/db/client";
import { entreprise } from "@/db/schema";
import { eq } from "drizzle-orm";

/** Tâche planifiée (voir crontab) : un job « bienvenue-entreprise » par entreprise qui a ACTIVÉ la séquence de bienvenue (désactivée par défaut). */
const verifierBienvenue: Task = async (_payload, helpers) => {
  const entreprises = await db.select({ id: entreprise.id }).from(entreprise).where(eq(entreprise.sequenceBienvenueActive, true));
  for (const e of entreprises) await helpers.addJob("bienvenue-entreprise", { entrepriseId: e.id });
  helpers.logger.info(`${entreprises.length} entreprise(s) programmée(s) pour la séquence de bienvenue`);
};

export default verifierBienvenue;
