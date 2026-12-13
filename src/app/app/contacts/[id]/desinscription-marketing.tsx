"use client";

import { useState, useTransition } from "react";
import { BellOff, Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { definirDesinscriptionMarketingContact } from "@/lib/actions/contact";
import { useT } from "@/lib/i18n/contexte";

/**
 * Messages marketing d'un contact (2026-12-13) : dit s'il est désinscrit (lien de désinscription d'un e-mail, ou « STOP » noté à la main) et permet de
 * le marquer ou de lever la marque. Un contact désinscrit est ignoré par les campagnes ; ses devis et factures continuent de partir.
 */
export function DesinscriptionMarketing({ contactId, desinscritLe, peutModifier }: { contactId: string; desinscritLe: string | null; peutModifier: boolean }) {
  const t = useT();
  const [enCours, demarrer] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const desinscrit = desinscritLe !== null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-sm">
      <div className="flex items-center gap-2">
        {desinscrit ? <BellOff className="size-4 text-amber-600" aria-hidden /> : <Bell className="size-4 text-muted-foreground" aria-hidden />}
        <span>
          {desinscrit
            ? t("Désinscrit des messages marketing depuis le {date} : il est ignoré par les campagnes.", { date: new Intl.DateTimeFormat(t.locale, { dateStyle: "medium" }).format(new Date(desinscritLe)) })
            : t("Reçoit les messages marketing (campagnes).")}
        </span>
      </div>
      {peutModifier ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={enCours}
          onClick={() =>
            demarrer(async () => {
              const r = await definirDesinscriptionMarketingContact(contactId, !desinscrit);
              setErreur(r.erreur ?? null);
            })
          }
        >
          {desinscrit ? t("Lever la désinscription") : t("Marquer comme désinscrit (STOP)")}
        </Button>
      ) : null}
      {erreur ? <p className="w-full text-xs text-destructive">{erreur}</p> : null}
    </div>
  );
}
