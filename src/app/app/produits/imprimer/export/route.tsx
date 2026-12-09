import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { avecEntreprise } from "@/db/client";
import { recupererUtilisateurConnecte } from "@/lib/session";
import { peut } from "@/lib/permissions";
import { getT } from "@/lib/i18n/langue";
import { ecrireCsv } from "@/lib/export/csv";
import { logoPourPDF } from "@/lib/pdf/logo";
import { ListeProduitsPDF } from "@/lib/pdf/liste-produits";
import { lireListeProduits, lireOptions, tableauListe } from "@/lib/produits/liste-imprimable";

/**
 * GET /app/produits/imprimer/export?format=pdf|csv&description=1&code=1&achat=1&stock=1 — la liste des produits en PDF (téléchargé) ou en
 * fichier Excel (CSV). Même garde que la page : session et droit PRODUITS/VOIR revérifiés ici, lecture sous la protection par entreprise de
 * la session, jamais un identifiant d'entreprise venu de l'adresse. Le PDF et le CSV sortent du même tableau que l'écran d'impression.
 */
export async function GET(requete: Request) {
  const t = await getT();
  const u = await recupererUtilisateurConnecte();
  if (!u) return new NextResponse(t("Non authentifié"), { status: 401 });
  if (!peut(u, "PRODUITS", "VOIR")) return new NextResponse(t("Vous n'avez pas accès au catalogue Produits."), { status: 403 });

  const url = new URL(requete.url);
  const format = url.searchParams.get("format");
  if (format !== "pdf" && format !== "csv") return new NextResponse(t("Format inconnu"), { status: 400 });

  const { societe, lignes } = await avecEntreprise(u.entrepriseId, (tx) => lireListeProduits(tx, u.entrepriseId));
  const options = lireOptions(url.searchParams, societe.gereStock);
  const date = new Date();
  const jour = new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Douala" }).format(date); // AAAA-MM-JJ
  const nomFichier = `vertexone-produits-${jour}`;

  if (format === "csv") {
    const tableau = tableauListe(lignes, options, { produit: t("Produit"), description: t("Description"), code: t("Code-barres"), stock: t("Stock"), achat: t("Prix d'achat"), vente: t("Prix de vente") });
    return new NextResponse(ecrireCsv(tableau.entetes, tableau.lignes), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${nomFichier}.csv"`, "Cache-Control": "no-store" },
    });
  }

  const logoUrl = await logoPourPDF(societe.logoCleStockage, societe.logoTypeMime);
  const dateLongue = new Intl.DateTimeFormat(t.locale, { timeZone: "Africa/Douala", day: "numeric", month: "long", year: "numeric" }).format(date);
  const libelles = {
    titre: t("Liste des produits"),
    produit: t("Produit"),
    code: t("Code-barres"),
    stock: t("Stock"),
    achat: t("Prix d'achat"),
    vente: t("Prix de vente"),
    edite: t("Éditée le {date}", { date: dateLongue }),
    nombre: lignes.length === 1 ? t("{n} produit.", { n: 1 }) : t("{n} produits.", { n: lignes.length }),
    aucun: t("Aucun produit à imprimer."),
  };
  const pdf = await renderToBuffer(<ListeProduitsPDF entreprise={{ nom: societe.nom, niu: societe.niu }} logoUrl={logoUrl} lignes={lignes} options={options} libelles={libelles} genereLe={date} />);
  return new NextResponse(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${nomFichier}.pdf"`, "Cache-Control": "no-store" },
  });
}
