import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";
import { avecEntreprise } from "@/db/client";
import { recupererUtilisateurConnecte } from "@/lib/session";
import { peut } from "@/lib/permissions";
import { getT } from "@/lib/i18n/langue";
import { LogoEntreprise } from "@/components/logo-entreprise";
import { lireListeProduits } from "@/lib/produits/liste-imprimable";
import { ListeImprimable } from "./liste-imprimable";

/**
 * Liste des produits à imprimer, à télécharger en PDF ou pour Excel (2026-12-09). Cette page lit les données et compose l'en-tête (logo de
 * l'entreprise, titre, date) ; le tableau et ses colonnes à cocher sont dans `liste-imprimable.tsx`, l'export dans `export/route.tsx`.
 * À l'impression, menu, barre du haut, boutons et écran de démarrage disparaissent (`@media print` de globals.css).
 */
export default async function PageImprimerProduits() {
  const t = await getT();
  const u = await recupererUtilisateurConnecte();
  if (!u) redirect("/connexion");
  if (!peut(u, "PRODUITS", "VOIR")) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <Lock className="size-8 text-muted-foreground" aria-hidden />
        <p className="text-muted-foreground">{t("Vous n'avez pas accès au catalogue Produits.")}</p>
      </div>
    );
  }

  const { societe, lignes } = await avecEntreprise(u.entrepriseId, (tx) => lireListeProduits(tx, u.entrepriseId));
  const date = new Date().toLocaleDateString(t.locale, { timeZone: "Africa/Douala", day: "numeric", month: "long", year: "numeric" });

  const entete = (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-4 border-b border-neutral-300 pb-4">
      <div className="flex items-center gap-4">
        <LogoEntreprise taille="bandeau" entrepriseId={u.entrepriseId} logoCleStockage={societe.logoCleStockage} nomEntreprise={societe.nom} className="shadow-none ring-0" />
        <div>
          <p className="text-lg font-semibold">{societe.nom}</p>
          <p className="text-sm text-neutral-600">{t("Liste des produits")}</p>
        </div>
      </div>
      <div className="text-right text-xs text-neutral-600">
        <p>{t("Éditée le {date}", { date })}</p>
        <p>{lignes.length === 1 ? t("{n} produit.", { n: 1 }) : t("{n} produits.", { n: lignes.length })}</p>
      </div>
    </div>
  );

  return (
    <div className="flex max-w-4xl flex-col gap-5">
      <Link href="/app/produits" className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground print:hidden">
        <ArrowLeft className="size-3.5" aria-hidden />
        {t("Retour aux produits")}
      </Link>
      <ListeImprimable lignes={lignes} gereStock={societe.gereStock} entete={entete} />
    </div>
  );
}
