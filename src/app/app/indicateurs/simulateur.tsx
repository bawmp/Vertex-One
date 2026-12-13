"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formaterFCFA } from "@/lib/facturation/calcul";
import { simuler } from "@/lib/indicateurs/calcul";
import { useT } from "@/lib/i18n/contexte";

type Base = { visiteurs: number; tauxConversion: number; panierMoyen: number; depensesMarketing: number; valeurClient: number | null; nouveauxClients: number; chiffreAffaires: number };

/** « Et si… ? » : on déplace trois curseurs (conversion, panier moyen, publicité) et l'on voit tout de suite l'effet sur les clients, le chiffre d'affaires et le coût d'un client. */
export function Simulateur({ base }: { base: Base | null }) {
  const t = useT();
  const [taux, setTaux] = useState(base?.tauxConversion ?? 0);
  const [panier, setPanier] = useState(base?.panierMoyen ?? 0);
  const [depenses, setDepenses] = useState(base?.depensesMarketing ?? 0);

  if (!base) {
    return <p className="text-sm text-muted-foreground">{t("Pour essayer des hypothèses, il faut un mois avec des visiteurs saisis, au moins un nouveau client et un panier moyen. Saisissez vos visiteurs ci-dessous.")}</p>;
  }
  const r = simuler({ visiteurs: base.visiteurs, tauxConversion: taux, panierMoyen: panier, depensesMarketing: depenses, valeurClient: base.valeurClient });
  const maxTaux = Math.max(2, Math.ceil(base.tauxConversion * 3 * 10) / 10);
  const maxPanier = Math.max(10_000, Math.ceil((base.panierMoyen * 2) / 1000) * 1000);
  const maxDepenses = Math.max(100_000, Math.ceil((base.depensesMarketing * 2) / 10_000) * 10_000);
  const modifie = taux !== base.tauxConversion || panier !== base.panierMoyen || depenses !== base.depensesMarketing;
  const fr = (n: number) => n.toString().replace(".", ",");
  const delta = (v: number, ref: number) => (ref === 0 ? null : Math.round(((v - ref) / ref) * 100));

  const curseur = (id: string, libelle: string, valeur: number, max: number, pas: number, set: (v: number) => void, affichage: string) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="flex items-baseline justify-between gap-2 text-sm">
        <span>{libelle}</span>
        <span className="font-semibold tabular-nums">{affichage}</span>
      </label>
      <input id={id} type="range" min={0} max={max} step={pas} value={valeur} onChange={(e) => set(Number(e.target.value))} className="w-full accent-primary" />
    </div>
  );
  const resultat = (libelle: string, valeur: string, d: number | null, meilleurSiHausse = true) => (
    <div className="rounded-xl border bg-card p-3">
      <p className="text-xs text-muted-foreground">{libelle}</p>
      <p className="text-xl font-semibold tabular-nums">{valeur}</p>
      {modifie && d !== null && d !== 0 ? (
        <p className={`text-xs font-medium ${(d > 0) === meilleurSiHausse ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"}`}>
          {d > 0 ? "▲" : "▼"} {Math.abs(d)} % {t("par rapport à ce mois-ci")}
        </p>
      ) : null}
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-3">
        {curseur("sim-taux", t("Taux de conversion"), taux, maxTaux, 0.1, setTaux, `${fr(taux)} %`)}
        {curseur("sim-panier", t("Panier moyen"), panier, maxPanier, 500, setPanier, formaterFCFA(panier))}
        {curseur("sim-depenses", t("Dépenses de publicité"), depenses, maxDepenses, 5000, setDepenses, formaterFCFA(depenses))}
      </div>
      <div aria-live="polite" className="grid gap-3 sm:grid-cols-4">
        {resultat(t("Nouveaux clients"), String(r.nouveauxClients), delta(r.nouveauxClients, base.nouveauxClients))}
        {resultat(t("Chiffre d'affaires"), formaterFCFA(r.chiffreAffaires), delta(r.chiffreAffaires, base.chiffreAffaires))}
        {resultat(t("Coût d'un nouveau client (CAC)"), r.cac === null ? "—" : formaterFCFA(r.cac), r.cac === null || base.nouveauxClients === 0 ? null : delta(r.cac, Math.round(base.depensesMarketing / base.nouveauxClients)), false)}
        <div className={`rounded-xl border p-3 ${r.verdict === "SAIN" ? "border-emerald-600/40 bg-emerald-500/5" : r.verdict === "SOUS_LA_REGLE" ? "border-amber-600/50 bg-amber-500/5" : ""}`}>
          <p className="text-xs text-muted-foreground">{t("Valeur d'un client ÷ coût d'acquisition")}</p>
          <p className="text-xl font-semibold tabular-nums">{r.ratio === null ? "—" : fr(r.ratio)}</p>
          <p className="text-xs text-muted-foreground">{r.verdict === "SAIN" ? t("Au-dessus de la règle des 3") : r.verdict === "SOUS_LA_REGLE" ? t("Sous la règle des 3") : t("À calculer")}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{t("Une simulation n'enregistre rien : c'est un essai, pour décider où agir.")}</p>
        <Button type="button" variant="outline" size="sm" disabled={!modifie} onClick={() => { setTaux(base.tauxConversion); setPanier(base.panierMoyen); setDepenses(base.depensesMarketing); }}>
          <RotateCcw data-icon="inline-start" aria-hidden />
          {t("Revenir aux chiffres du mois")}
        </Button>
      </div>
    </div>
  );
}
