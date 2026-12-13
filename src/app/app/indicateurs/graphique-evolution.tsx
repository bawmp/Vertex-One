"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formaterFCFA } from "@/lib/facturation/calcul";
import { variation, type PointSerie } from "@/lib/indicateurs/calcul";
import { useT } from "@/lib/i18n/contexte";

type Mesure = "chiffreAffaires" | "nouveauxClients" | "commandes" | "leadsCrees";

/**
 * L'évolution sur 12 mois, en barres (SVG, sans bibliothèque) : on choisit ce qu'on regarde (chiffre d'affaires, nouveaux clients, commandes, leads),
 * on survole ou on met le focus sur une barre pour lire sa valeur et son évolution, et un clic (ou Entrée) ouvre ce mois-là.
 */
export function GraphiqueEvolution({ serie, moisAffiche }: { serie: PointSerie[]; moisAffiche: string }) {
  const t = useT();
  const router = useRouter();
  const [mesure, setMesure] = useState<Mesure>("chiffreAffaires");
  const indexAffiche = Math.max(0, serie.findIndex((p) => p.mois === moisAffiche));
  const [survol, setSurvol] = useState<number | null>(null);
  const actif = survol ?? indexAffiche;

  const mesures: { cle: Mesure; libelle: string }[] = [
    { cle: "chiffreAffaires", libelle: t("Chiffre d'affaires") },
    { cle: "nouveauxClients", libelle: t("Nouveaux clients") },
    { cle: "commandes", libelle: t("Commandes") },
    { cle: "leadsCrees", libelle: t("Leads créés") },
  ];
  const format = (v: number) => (mesure === "chiffreAffaires" ? formaterFCFA(v) : new Intl.NumberFormat("fr-FR").format(v));
  const valeurs = serie.map((p) => p[mesure]);
  const maximum = Math.max(1, ...valeurs);
  const L = 720;
  const H = 190;
  const bande = (L - 16) / serie.length;
  const libelleMois = (m: string, long = false) => new Intl.DateTimeFormat(t.locale, { month: long ? "long" : "short", year: long ? "numeric" : undefined, timeZone: "UTC" }).format(new Date(`${m}-15T12:00:00Z`));
  const courant = serie[actif];
  const precedent = actif > 0 ? serie[actif - 1][mesure] : null;
  const evolution = variation(courant[mesure], precedent);
  const aucune = valeurs.every((v) => v === 0);

  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label={t("Ce que vous regardez")} className="flex flex-wrap gap-2">
        {mesures.map((m) => (
          <button
            key={m.cle}
            type="button"
            aria-pressed={mesure === m.cle}
            onClick={() => setMesure(m.cle)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${mesure === m.cle ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"}`}
          >
            {m.libelle}
          </button>
        ))}
      </div>

      <svg viewBox={`0 0 ${L} ${H + 28}`} role="group" aria-label={t("Évolution sur 12 mois")} className="h-auto w-full overflow-visible" onMouseLeave={() => setSurvol(null)}>
        {[0.25, 0.5, 0.75, 1].map((r) => (
          <line key={r} x1={8} x2={L - 8} y1={H - H * r} y2={H - H * r} className="stroke-border" strokeDasharray="3 4" />
        ))}
        {serie.map((p, i) => {
          const hauteur = aucune ? 0 : Math.max(p[mesure] > 0 ? 4 : 0, (p[mesure] / maximum) * (H - 8));
          const x = 8 + i * bande + bande * 0.18;
          const l = bande * 0.64;
          const selectionne = i === indexAffiche;
          return (
            <g key={p.mois}>
              <rect
                x={x}
                y={H - hauteur}
                width={l}
                height={hauteur}
                rx={5}
                className="fill-primary transition-[opacity] duration-150"
                opacity={i === actif ? 1 : selectionne ? 0.85 : 0.35}
              />
              {/* Zone cliquable pleine hauteur : facile à viser, même pour un mois sans activité. */}
              <rect
                x={8 + i * bande}
                y={0}
                width={bande}
                height={H}
                fill="transparent"
                tabIndex={0}
                role="button"
                aria-label={`${libelleMois(p.mois, true)} : ${format(p[mesure])}`}
                className="cursor-pointer outline-none focus-visible:stroke-primary focus-visible:stroke-2"
                onMouseEnter={() => setSurvol(i)}
                onFocus={() => setSurvol(i)}
                onBlur={() => setSurvol(null)}
                onClick={() => router.push(`/app/indicateurs?mois=${p.mois}`)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    router.push(`/app/indicateurs?mois=${p.mois}`);
                  }
                }}
              />
              <text x={8 + i * bande + bande / 2} y={H + 18} textAnchor="middle" className={`text-[11px] ${selectionne ? "fill-foreground font-semibold" : "fill-muted-foreground"}`}>
                {libelleMois(p.mois)}
              </text>
            </g>
          );
        })}
      </svg>

      <p aria-live="polite" className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
        <span className="font-medium capitalize">{libelleMois(courant.mois, true)}</span>
        <span className="text-lg font-semibold tabular-nums">{format(courant[mesure])}</span>
        {evolution !== null ? (
          <span className={`text-xs font-medium ${evolution >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"}`}>
            {evolution >= 0 ? "▲" : "▼"} {Math.abs(evolution).toString().replace(".", ",")} % {t("par rapport au mois d'avant")}
          </span>
        ) : null}
        <span className="text-xs text-muted-foreground">{t("Cliquez sur un mois pour l'ouvrir.")}</span>
      </p>
      {aucune ? <p className="text-xs text-muted-foreground">{t("Pas encore d'activité sur ces 12 mois : le graphique se dessinera avec vos premières factures et vos premiers leads.")}</p> : null}
    </div>
  );
}
