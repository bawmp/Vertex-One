"use client";

import { useState } from "react";
import { Info } from "lucide-react";
import { Card } from "@/components/ui/card";
import { useT } from "@/lib/i18n/contexte";

/** « ▲ 12 % » en vert quand c'est bon (ou en rouge quand ça se dégrade) ; « — » quand le mois précédent ne permet pas de comparer. */
function Variation({ valeur, meilleurSiHausse }: { valeur: number | null; meilleurSiHausse: boolean }) {
  if (valeur === null) return <span className="text-xs text-muted-foreground">—</span>;
  if (valeur === 0) return <span className="text-xs text-muted-foreground">= 0 %</span>;
  const bon = (valeur > 0) === meilleurSiHausse;
  return (
    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${bon ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-rose-500/10 text-rose-700 dark:text-rose-400"}`}>
      {valeur > 0 ? "▲" : "▼"} {Math.abs(valeur).toString().replace(".", ",")} %
    </span>
  );
}

/**
 * Un indicateur : sa valeur, son évolution et — au clic sur « i » — comment il se calcule et comment l'améliorer. La formule et le conseil sont ceux du
 * cours : l'apprenant comprend ce qu'il lit au lieu de simplement le lire.
 */
export function CarteIndicateur({
  libelle, valeur, aide, variationPct, meilleurSiHausse = true, formule, conseil, accent,
}: {
  libelle: string;
  valeur: string;
  aide?: string;
  variationPct?: number | null;
  meilleurSiHausse?: boolean;
  formule?: string;
  conseil?: string;
  accent?: "primary" | "ambre" | "vert";
}) {
  const t = useT();
  const [ouvert, setOuvert] = useState(false);
  const barre = accent === "ambre" ? "bg-amber-500" : accent === "vert" ? "bg-emerald-500" : "bg-primary";
  return (
    <Card className="relative gap-1 overflow-hidden p-4 transition-shadow hover:shadow-md">
      <span aria-hidden className={`absolute inset-x-0 top-0 h-0.5 ${barre}`} />
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs text-muted-foreground">{libelle}</p>
        {formule || conseil ? (
          <button type="button" aria-expanded={ouvert} aria-label={t("Comprendre : {indicateur}", { indicateur: libelle })} onClick={() => setOuvert((o) => !o)} className={`rounded-full p-0.5 transition-colors hover:bg-muted ${ouvert ? "text-primary" : "text-muted-foreground"}`}>
            <Info className="size-3.5" aria-hidden />
          </button>
        ) : null}
      </div>
      <div className="flex flex-col items-start gap-1">
        <p className="text-2xl font-semibold tabular-nums">{valeur}</p>
        {variationPct !== undefined ? <Variation valeur={variationPct} meilleurSiHausse={meilleurSiHausse} /> : null}
      </div>
      {aide ? <p className="text-xs text-muted-foreground">{aide}</p> : null}
      {ouvert ? (
        <div className="mt-2 flex animate-in flex-col gap-1.5 rounded-lg bg-muted/60 p-3 text-xs fade-in slide-in-from-top-1 duration-200">
          {formule ? (
            <p>
              <span className="font-medium">{t("Comment ça se calcule")} : </span>
              {formule}
            </p>
          ) : null}
          {conseil ? (
            <p>
              <span className="font-medium">{t("Comment l'améliorer")} : </span>
              {conseil}
            </p>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
