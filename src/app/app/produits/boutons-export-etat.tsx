import { FileDown, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getT } from "@/lib/i18n/langue";

/**
 * Les deux téléchargements d'un état du stock (PDF et Excel), à poser dans l'en-tête de la page. Ce sont de simples liens vers
 * `/app/produits/export-etat` : la page n'a rien à calculer, et l'export revérifie lui-même session, droit et stock activé.
 * `parametres` reprend ce que la page affiche (la date et le dépôt de « Valeur du stock »).
 */
export async function BoutonsExportEtat({ vue, parametres = {} }: { vue: "valeur" | "reappro" | "peremptions"; parametres?: Record<string, string | null | undefined> }) {
  const t = await getT();
  const adresse = (format: "pdf" | "csv") => {
    const q = new URLSearchParams({ vue, format });
    for (const [k, v] of Object.entries(parametres)) if (v) q.set(k, v);
    return `/app/produits/export-etat?${q.toString()}`;
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" render={<a href={adresse("pdf")} download />} nativeButton={false}>
        <FileDown data-icon="inline-start" aria-hidden />
        {t("Télécharger en PDF")}
      </Button>
      <Button variant="outline" size="sm" render={<a href={adresse("csv")} download />} nativeButton={false}>
        <FileSpreadsheet data-icon="inline-start" aria-hidden />
        {t("Télécharger pour Excel")}
      </Button>
    </div>
  );
}
