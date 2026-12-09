"use client";

import { useState, type ReactNode } from "react";
import { FileDown, FileSpreadsheet, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formaterFCFA } from "@/lib/facturation/calcul";
import { nomAvecVariante, type LigneListe, type OptionsListe } from "@/lib/produits/liste-imprimable";
import { useT } from "@/lib/i18n/contexte";

/**
 * Écran de la liste des produits : les colonnes se cochent et le tableau change AUSSITÔT (aucun rechargement), puis trois sorties — imprimer,
 * PDF, Excel — qui reprennent exactement les colonnes affichées (elles passent par l'adresse de l'export, voir `export/route.tsx`).
 */
export function ListeImprimable({ lignes, gereStock, entete }: { lignes: LigneListe[]; gereStock: boolean; entete: ReactNode }) {
  const t = useT();
  const [options, setOptions] = useState<OptionsListe>({ description: true, code: false, achat: false, stock: false });

  const cases: { nom: keyof OptionsListe; libelle: string; visible: boolean }[] = [
    { nom: "description", libelle: t("Descriptions"), visible: true },
    { nom: "code", libelle: t("Code-barres"), visible: true },
    { nom: "achat", libelle: t("Prix d'achat"), visible: true },
    { nom: "stock", libelle: t("Stock disponible"), visible: gereStock },
  ];
  const parametres = (Object.keys(options) as (keyof OptionsListe)[]).filter((k) => options[k]).map((k) => `${k}=1`);
  const adresse = (format: "pdf" | "csv") => `/app/produits/imprimer/export?${["format=" + format, ...parametres].join("&")}`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 print:hidden">
        <fieldset className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <legend className="sr-only">{t("À faire figurer :")}</legend>
          <span className="text-muted-foreground" aria-hidden>{t("À faire figurer :")}</span>
          {cases
            .filter((c) => c.visible)
            .map((c) => (
              <label key={c.nom} className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" checked={options[c.nom]} onChange={(e) => setOptions((o) => ({ ...o, [c.nom]: e.target.checked }))} className="size-4 accent-primary" />
                {c.libelle}
              </label>
            ))}
        </fieldset>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={() => window.print()}>
            <Printer data-icon="inline-start" aria-hidden />
            {t("Imprimer la liste")}
          </Button>
          <Button variant="outline" render={<a href={adresse("pdf")} download />} nativeButton={false}>
            <FileDown data-icon="inline-start" aria-hidden />
            {t("Télécharger en PDF")}
          </Button>
          <Button variant="outline" render={<a href={adresse("csv")} download />} nativeButton={false}>
            <FileSpreadsheet data-icon="inline-start" aria-hidden />
            {t("Télécharger pour Excel")}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{t("Le PDF et le fichier Excel reprennent les colonnes cochées. Le PDF s'envoie facilement par WhatsApp ou par email.")}</p>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-white p-6 text-black print:overflow-visible print:rounded-none print:border-0 print:p-0">
        {entete}
        {lignes.length === 0 ? (
          <p className="py-8 text-center text-sm text-neutral-600">{t("Aucun produit à imprimer.")}</p>
        ) : (
          <table className="w-full min-w-[32rem] border-collapse text-sm print:min-w-0">
            <thead className="table-header-group">
              <tr className="border-b-2 border-neutral-800 text-left text-xs uppercase tracking-wide text-neutral-700">
                <th className="py-2 pr-3 font-semibold">{t("Produit")}</th>
                {options.code ? <th className="px-3 py-2 font-semibold">{t("Code-barres")}</th> : null}
                {options.stock ? <th className="px-3 py-2 text-right font-semibold">{t("Stock")}</th> : null}
                {options.achat ? <th className="px-3 py-2 text-right font-semibold">{t("Prix d'achat")}</th> : null}
                <th className="py-2 pl-3 text-right font-semibold">{t("Prix de vente")}</th>
              </tr>
            </thead>
            <tbody>
              {lignes.map((l) => (
                <tr key={l.id} className="break-inside-avoid border-b border-neutral-200 align-top">
                  <td className="py-2 pr-3">
                    <p className="font-medium">{nomAvecVariante(l)}</p>
                    {options.description && l.description ? <p className="whitespace-pre-line text-xs text-neutral-600">{l.description}</p> : null}
                  </td>
                  {options.code ? <td className="px-3 py-2 font-mono text-xs">{l.codeBarres ?? ""}</td> : null}
                  {options.stock ? <td className="px-3 py-2 text-right tabular-nums">{l.stock ?? "—"}</td> : null}
                  {options.achat ? <td className="px-3 py-2 text-right tabular-nums">{formaterFCFA(l.prixAchat)}</td> : null}
                  <td className="py-2 pl-3 text-right font-semibold tabular-nums">{formaterFCFA(l.prixVente)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
