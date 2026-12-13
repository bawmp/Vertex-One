"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Champ } from "@/components/formulaire/champ";
import { enregistrerChiffresIndicateurs, type EtatIndicateurs } from "@/lib/actions/indicateurs";
import { useT } from "@/lib/i18n/contexte";

/** Les deux chiffres du mois que Vertex One ne connaît pas : les visiteurs (ou messages reçus) et les dépenses de publicité. */
export function FormulaireChiffres({ mois, visiteurs, depensesMarketing }: { mois: string; visiteurs: number | null; depensesMarketing: number | null }) {
  const t = useT();
  const [etat, action, enCours] = useActionState<EtatIndicateurs, FormData>(enregistrerChiffresIndicateurs, null);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="mois" value={mois} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Champ label={t("Visiteurs ou messages reçus")} name="visiteurs" inputMode="numeric" defaultValue={visiteurs ?? ""} aide={t("Visiteurs du site, ou personnes qui vous ont écrit sur WhatsApp ce mois-ci.")} />
        <Champ label={t("Dépenses de publicité (FCFA)")} name="depensesMarketing" inputMode="numeric" defaultValue={depensesMarketing ?? ""} aide={t("Publicité Facebook, TikTok, affiches… : tout ce que vous avez payé pour trouver des clients.")} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={enCours}>
          {enCours ? <Spinner /> : null}
          {t("Enregistrer ces chiffres")}
        </Button>
        {etat?.ok ? <span role="status" className="text-sm text-emerald-700 dark:text-emerald-400">{t("Chiffres enregistrés.")}</span> : null}
        {etat?.erreur ? <span role="alert" className="text-sm text-destructive">{etat.erreur}</span> : null}
      </div>
    </form>
  );
}
