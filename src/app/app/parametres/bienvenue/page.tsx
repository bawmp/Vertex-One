import { redirect } from "next/navigation";
import Link from "next/link";
import { HandHeart, ShieldCheck } from "lucide-react";
import { avecEntreprise } from "@/db/client";
import { recupererUtilisateurConnecte } from "@/lib/session";
import { peut } from "@/lib/permissions";
import { apercuBienvenue, lireConfigurationBienvenue } from "@/lib/crm/bienvenue-executer";
import { MODELES_BIENVENUE, ecrireDelaisBienvenue } from "@/lib/crm/bienvenue";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormulaireBienvenue } from "./formulaire-bienvenue";
import { getT } from "@/lib/i18n/langue";

export default async function PageBienvenue() {
  const t = await getT();
  const utilisateurConnecte = await recupererUtilisateurConnecte();
  if (!utilisateurConnecte) redirect("/connexion");
  if (!peut(utilisateurConnecte, "PARAMETRES", "MODIFIER")) redirect("/app");

  const { config, apercu } = await avecEntreprise(utilisateurConnecte.entrepriseId, async (tx) => ({
    config: await lireConfigurationBienvenue(tx, utilisateurConnecte.entrepriseId),
    apercu: await apercuBienvenue(tx, utilisateurConnecte.entrepriseId),
  }));
  if (!config) redirect("/app");

  const format = new Intl.DateTimeFormat(t.locale, { dateStyle: "medium", timeZone: "UTC" });
  const dus = apercu?.dus ?? [];
  const reperes = { nom: "{nom}", entreprise: "{entreprise}" };

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
          <HandHeart className="size-6" aria-hidden />
          {t("Bienvenue des nouveaux leads")}
          <Badge variant={config.active ? "success" : "neutral"}>{config.active ? t("Activée") : t("Désactivée")}</Badge>
        </h1>
        <p className="text-muted-foreground">{t("Chaque nouveau lead qui a accepté de recevoir vos messages reçoit une petite série d'e-mails de présentation, aux jours choisis.")}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("Réglages")}</CardTitle>
        </CardHeader>
        <CardContent>
          <FormulaireBienvenue actifInitial={config.active} delaisInitiaux={ecrireDelaisBienvenue(config.delais)} plafondInitial={config.plafond} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="size-4" aria-hidden />
            {t("Les garde-fous")}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-1.5 text-sm text-muted-foreground">
          <p>{t("• Désactivée tant que vous ne l'activez pas : rien ne part sans votre accord.")}</p>
          <p>{t("• Seuls reçoivent ces e-mails les leads qui ont donné leur accord (formulaire rempli par eux-mêmes, ou case cochée par vous) et qui ont une adresse e-mail.")}</p>
          <p>{t("• Chaque e-mail porte un lien « Se désinscrire en un clic » ; la séquence s'arrête dès que la personne se désinscrit, répond, est qualifiée ou devient cliente.")}</p>
          <p>{t("• Passage chaque matin, du lundi au samedi, vers 8 h 30 (heure de Douala). Un envoi dû depuis plus de 5 jours est abandonné.")}</p>
          <p>{t("• Les leads créés avant cette fonction, ou importés, n'ont pas d'accord enregistré : ils ne reçoivent rien.")}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{config.active ? t("Au prochain passage") : t("Ce qui partirait si vous l'activiez")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {dus.length === 0 ? (
            <p className="text-muted-foreground">{t("Aucun e-mail dû aujourd'hui.")}</p>
          ) : (
            <>
              <p>{dus.length > 1 ? t("{n} e-mails partiraient au prochain passage :", { n: dus.length }) : t("{n} e-mail partirait au prochain passage :", { n: dus.length })}</p>
              <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
                {dus.slice(0, 12).map((d) => (
                  <li key={d.id}>
                    <Link href={`/app/leads/${d.id}`} className="font-medium text-foreground hover:underline">
                      {d.nom}
                    </Link>{" "}
                    — {t("étape {etape} sur {n}", { etape: d.etape, n: config.delais.length })} ({t("prévu le {date}", { date: format.format(new Date(`${d.jour}T12:00:00Z`)) })})
                  </li>
                ))}
                {dus.length > 12 ? <li>{t("… et {n} autres", { n: dus.length - 12 })}</li> : null}
              </ul>
            </>
          )}
          {(apercu?.aVenir ?? 0) > 0 ? <p className="text-xs text-muted-foreground">{t("{n} autres leads ont un envoi prévu plus tard.", { n: apercu?.aVenir ?? 0 })}</p> : null}
          {(apercu?.sansAccord ?? 0) > 0 ? <p className="text-xs text-muted-foreground">{t("{n} leads avec une adresse e-mail n'ont pas donné leur accord : ils ne reçoivent rien.", { n: apercu?.sansAccord ?? 0 })}</p> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("Les messages envoyés")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {config.delais.map((jours, i) => {
            const mo = MODELES_BIENVENUE[Math.min(i, MODELES_BIENVENUE.length - 1)];
            return (
              <details key={i} className="rounded-lg border px-3 py-2 text-sm">
                <summary className="cursor-pointer font-medium">
                  {t("Étape {etape} — {libelle}", { etape: i + 1, libelle: t(mo.libelle) })} <span className="font-normal text-muted-foreground">({t("J+{jours}", { jours })})</span>
                </summary>
                <p className="mt-2 text-xs text-muted-foreground">{t("Objet : {objet}", { objet: t(mo.objet, reperes) })}</p>
                <p className="mt-1 whitespace-pre-wrap text-xs">{t(mo.message, reperes)}</p>
              </details>
            );
          })}
          <p className="text-xs text-muted-foreground">{t("« {nom} » devient le nom du lead et « {entreprise} » le nom de votre entreprise, dans la langue de la personne qui suit le lead.")}</p>
        </CardContent>
      </Card>
    </div>
  );
}
