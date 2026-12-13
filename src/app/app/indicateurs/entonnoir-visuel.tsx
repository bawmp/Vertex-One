"use client";

import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import { useT } from "@/lib/i18n/contexte";

export type EtapeVisuelle = {
  cle: string;
  libelle: string;
  nombre: number | null;
  /** Taux de passage depuis l'étape précédente (en %), nul pour la première étape ou quand une des deux est inconnue. */
  taux: number | null;
  perdus: number | null;
  /** Le conseil proposé quand on s'intéresse à CE passage (déjà traduit). */
  conseil: string;
  faible: boolean;
  /** « À saisir » / « Saisi à la main » pour la première étape. */
  origine?: string;
};

/**
 * L'entonnoir en barres proportionnelles : chaque étape est cliquable (ou activable au clavier) et affiche un conseil pour améliorer CE passage ;
 * le passage où l'on perd le plus de monde est souligné en orange et ouvert par défaut.
 */
export function EntonnoirVisuel({ etapes }: { etapes: EtapeVisuelle[] }) {
  const t = useT();
  const parDefaut = Math.max(0, etapes.findIndex((e) => e.faible));
  const [choisie, setChoisie] = useState(parDefaut);
  const maximum = Math.max(1, ...etapes.map((e) => e.nombre ?? 0));
  const etape = etapes[choisie];

  return (
    <div className="flex flex-col gap-2">
      <div role="list" className="flex flex-col gap-1.5">
        {etapes.map((e, i) => {
          const largeur = e.nombre === null ? 0 : Math.max(e.nombre > 0 ? 3 : 0, (e.nombre / maximum) * 100);
          const selection = i === choisie;
          return (
            <div role="listitem" key={e.cle}>
              {i > 0 ? (
                <p className="pl-1 text-[11px] text-muted-foreground">
                  ↓ {e.taux === null ? t("passage inconnu") : t("{taux} passent", { taux: `${e.taux.toString().replace(".", ",")} %` })}
                  {e.perdus ? ` · ${t("{n} perdus", { n: new Intl.NumberFormat("fr-FR").format(e.perdus) })}` : ""}
                </p>
              ) : null}
              <button
                type="button"
                aria-pressed={selection}
                onClick={() => setChoisie(i)}
                className={`group relative flex w-full items-center gap-3 overflow-hidden rounded-xl border px-3 py-2.5 text-left transition-colors ${selection ? "border-primary bg-primary/5" : "hover:bg-muted/50"} ${e.faible ? "ring-2 ring-amber-500/60" : ""}`}
              >
                <span aria-hidden className="absolute inset-y-0 left-0 bg-primary/10 transition-[width] duration-500" style={{ width: `${largeur}%` }} />
                <span className="relative flex flex-1 items-center gap-2 text-sm font-medium">
                  {e.faible ? <TriangleAlert className="size-4 text-amber-600" aria-hidden /> : null}
                  {e.libelle}
                </span>
                <span className="relative text-lg font-semibold tabular-nums">{e.nombre === null ? "—" : new Intl.NumberFormat("fr-FR").format(e.nombre)}</span>
              </button>
            </div>
          );
        })}
      </div>
      <div aria-live="polite" className="rounded-xl bg-muted/50 px-4 py-3 text-sm">
        <p className="font-medium">{etape.libelle}</p>
        <p className="text-muted-foreground">{etape.origine ? `${etape.origine}. ` : ""}{etape.conseil}</p>
      </div>
    </div>
  );
}
