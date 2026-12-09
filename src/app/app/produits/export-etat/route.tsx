import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { avecEntreprise } from "@/db/client";
import { recupererUtilisateurConnecte } from "@/lib/session";
import { peut } from "@/lib/permissions";
import { getT } from "@/lib/i18n/langue";
import { ecrireCsv } from "@/lib/export/csv";
import { logoPourPDF } from "@/lib/pdf/logo";
import { EtatStockPDF } from "@/lib/pdf/etat-stock";
import { gestionStockActive, MESSAGE_STOCK_DESACTIVE } from "@/lib/produits/gestion-stock";
import { construireEtat, nomEtLogoEntreprise, VUES_ETAT, type VueEtat } from "@/lib/produits/etats-stock";

/**
 * GET /app/produits/export-etat?vue=valeur|reappro|peremptions&format=pdf|csv[&date=AAAA-MM-JJ&depot=…] — un état du stock en PDF (téléchargé) ou
 * en fichier Excel (CSV). Même garde que les pages : session, droit PRODUITS/VOIR et gestion de stock activée, revérifiés ici ; lecture sous la
 * protection par entreprise de la session, le dépôt demandé est relu parmi ceux de l'entreprise (jamais cru tel quel). Le PDF et le CSV sortent du
 * même tableau (`construireEtat`).
 */
export async function GET(requete: Request) {
  const t = await getT();
  const u = await recupererUtilisateurConnecte();
  if (!u) return new NextResponse(t("Non authentifié"), { status: 401 });
  if (!peut(u, "PRODUITS", "VOIR")) return new NextResponse(t("Vous n'avez pas accès au catalogue Produits."), { status: 403 });

  const url = new URL(requete.url);
  const format = url.searchParams.get("format");
  const vue = url.searchParams.get("vue") as VueEtat | null;
  if (format !== "pdf" && format !== "csv") return new NextResponse(t("Format inconnu"), { status: 400 });
  if (!vue || !VUES_ETAT.includes(vue)) return new NextResponse(t("Document inconnu"), { status: 404 });

  const donnees = await avecEntreprise(u.entrepriseId, async (tx) => {
    if (!(await gestionStockActive(tx, u.entrepriseId))) return null;
    return { etat: await construireEtat(tx, u.entrepriseId, vue, url.searchParams, t), societe: await nomEtLogoEntreprise(tx, u.entrepriseId) };
  });
  if (!donnees) return new NextResponse(t(MESSAGE_STOCK_DESACTIVE), { status: 403 });
  const { etat, societe } = donnees;

  if (format === "csv") {
    return new NextResponse(ecrireCsv(etat.colonnes.map((c) => c.titre), etat.lignes.map((l) => l.map((c) => c.brut))), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="vertexone-${etat.fichier}.csv"`, "Cache-Control": "no-store" },
    });
  }

  const date = new Date();
  const dateLongue = new Intl.DateTimeFormat(t.locale, { timeZone: "Africa/Douala", day: "numeric", month: "long", year: "numeric" }).format(date);
  const logoUrl = await logoPourPDF(societe.logoCleStockage, societe.logoTypeMime);
  const nombre = etat.lignes.length === 1 ? t("{n} ligne.", { n: 1 }) : t("{n} lignes.", { n: etat.lignes.length });
  const pdf = await renderToBuffer(<EtatStockPDF entreprise={{ nom: societe.nom, niu: societe.niu }} logoUrl={logoUrl} etat={etat} edite={t("Éditée le {date}", { date: dateLongue })} nombre={nombre} genereLe={date} />);
  return new NextResponse(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="vertexone-${etat.fichier}.pdf"`, "Cache-Control": "no-store" },
  });
}
