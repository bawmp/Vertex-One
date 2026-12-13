import { LogoEntreprise } from "@/components/logo-entreprise";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { identiteVisuellePublique } from "@/lib/email/logo";
import { getTVisiteur } from "@/lib/i18n/langue";
import { annulerDesinscription, confirmerDesinscription } from "@/lib/actions/desinscription";
import { trouverLienDesinscription } from "@/lib/marketing/desinscription";

// Page publique, sans session : le jeton du lien est l'unique autorisation. Ouvrir le lien ne désinscrit rien (les logiciels de sécurité des messageries
// ouvrent les liens tout seuls) : la personne doit cliquer sur « Me désinscrire ». Le nom et le logo viennent de l'entreprise du lien.
export const dynamic = "force-dynamic";

export default async function PageDesinscription({ params }: { params: Promise<{ jeton: string }> }) {
  const { jeton } = await params;
  const t = await getTVisiteur();
  const lien = await trouverLienDesinscription(jeton);
  const identite = lien ? await identiteVisuellePublique(lien.entrepriseId) : null;
  const nom = identite?.nom ?? "";

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center gap-6 overflow-hidden bg-gradient-to-br from-marque-bleu-800 via-marque-bleu to-marque-bleu-700 px-4 py-10">
      <LogoEntreprise taille="hero" className="relative" entrepriseId={lien?.entrepriseId} logoCleStockage={identite?.logoCleStockage ?? null} nomEntreprise={nom || undefined} />
      {!lien ? (
        <p className="relative max-w-sm text-center text-marque-bleu-100/90">{t("Ce lien de désinscription n'est pas valide.")}</p>
      ) : lien.utiliseLe ? (
        <Card className="relative w-full max-w-sm">
          <CardHeader>
            <CardTitle>{t("Vous êtes désinscrit(e)")}</CardTitle>
            <CardDescription>{t("Vous ne recevrez plus de messages marketing de {nom}. Les documents que nous vous devons (devis, facture) continuent de vous être envoyés.", { nom })}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">{t("Une erreur ? Vous pouvez vous réabonner.")}</p>
            <form action={annulerDesinscription}>
              <input type="hidden" name="jeton" value={jeton} />
              <Button type="submit" variant="outline" size="sm">{t("Me réabonner")}</Button>
            </form>
          </CardContent>
        </Card>
      ) : (
        <Card className="relative w-full max-w-sm">
          <CardHeader>
            <CardTitle>{t("Se désinscrire")}</CardTitle>
            <CardDescription>{t("Voulez-vous ne plus recevoir les messages marketing de {nom} ?", { nom })}</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={confirmerDesinscription}>
              <input type="hidden" name="jeton" value={jeton} />
              <Button type="submit">{t("Me désinscrire")}</Button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
