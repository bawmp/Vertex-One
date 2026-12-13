import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ChartNoAxesCombined, CircleCheck, FlaskConical, Funnel, Lock, PiggyBank, Repeat, ShoppingBag, TrendingUp, TriangleAlert } from "lucide-react";
import { avecEntreprise } from "@/db/client";
import { recupererUtilisateurConnecte } from "@/lib/session";
import { Card } from "@/components/ui/card";
import { formaterFCFA } from "@/lib/facturation/calcul";
import { getT } from "@/lib/i18n/langue";
import { etapeLaPlusFaible, moisDeDouala, moisPrecedent, moisSuivant, moisValide, moyenne, passages, pourcentage, ratioValeurCac, valeurSurMarge, variation, verdictValeurCac, type EtapeEntonnoir } from "@/lib/indicateurs/calcul";
import { lireIndicateursMois, lireSerieMensuelle, lireValeurClient12Mois, type IndicateursMois } from "@/lib/indicateurs/lecture";
import { CarteIndicateur } from "./carte-indicateur";
import { EntonnoirVisuel, type EtapeVisuelle } from "./entonnoir-visuel";
import { FormulaireChiffres } from "./formulaire-chiffres";
import { GraphiqueEvolution } from "./graphique-evolution";
import { Simulateur } from "./simulateur";

const pct = (v: number | null) => (v === null ? "—" : `${v.toString().replace(".", ",")} %`);
const fcfa = (v: number | null) => (v === null ? "—" : formaterFCFA(v));
const nb = (v: number | null) => (v === null ? "—" : new Intl.NumberFormat("fr-FR").format(v));

function Section({ id, titre, Icone, couleur, children }: { id: string; titre: string; Icone: typeof Funnel; couleur: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex animate-in flex-col gap-3 fade-in slide-in-from-bottom-1 duration-300">
      <h2 id={id} className="flex items-center gap-2 text-sm font-medium">
        <span className={`flex size-6 items-center justify-center rounded-lg ${couleur}`}>
          <Icone className="size-3.5" aria-hidden />
        </span>
        {titre}
      </h2>
      {children}
    </section>
  );
}

export default async function PageIndicateurs({ searchParams }: { searchParams: Promise<{ mois?: string }> }) {
  const t = await getT();
  const u = await recupererUtilisateurConnecte();
  if (!u) redirect("/connexion");
  if (u.role !== "ADMIN") {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <Lock className="size-8 text-muted-foreground" aria-hidden />
        <p className="text-muted-foreground">{t("Les indicateurs commerciaux sont réservés à l'Administrateur.")}</p>
      </div>
    );
  }

  const courant = moisDeDouala(new Date());
  const demande = (await searchParams).mois;
  const mois = moisValide(demande) && demande <= courant ? demande : courant;

  const { actuel, precedent, valeurClient, serie } = await avecEntreprise(u.entrepriseId, async (tx) => ({
    actuel: await lireIndicateursMois(tx, u.entrepriseId, mois),
    precedent: await lireIndicateursMois(tx, u.entrepriseId, moisPrecedent(mois)),
    valeurClient: await lireValeurClient12Mois(tx, u.entrepriseId, mois),
    serie: await lireSerieMensuelle(tx, u.entrepriseId, mois, 12),
  }));

  const etapes = (i: IndicateursMois): EtapeEntonnoir[] => [
    { cle: "visiteurs", nombre: i.visiteurs },
    { cle: "leads", nombre: i.leadsCrees },
    { cle: "qualifies", nombre: i.qualifies },
    { cle: "clients", nombre: i.nouveauxClients },
  ];
  const etapesActuelles = etapes(actuel);
  const lesPassages = passages(etapesActuelles);
  const faible = etapeLaPlusFaible(lesPassages);
  const nomEtape: Record<EtapeEntonnoir["cle"], string> = { visiteurs: t("Visiteurs ou messages reçus"), leads: t("Leads créés"), qualifies: t("Prospects qualifiés"), clients: t("Nouveaux clients") };
  const conseilEtape: Record<EtapeEntonnoir["cle"], string> = {
    visiteurs: t("Le point de départ : les personnes qui vous ont trouvé ce mois-ci (site, WhatsApp, réseaux)."),
    leads: t("Améliorez l'offre gratuite et le formulaire d'inscription : c'est là que se joue la capture des contacts."),
    qualifies: t("Répondez vite (moins d'une heure) et posez les bonnes questions : un prospect qualifié a un vrai besoin, un budget et une échéance."),
    clients: t("Relancez les devis et les prospects restés sans réponse (WhatsApp, e-mail) et levez les freins : paiement, délai, garanties."),
  };
  const etapesVisuelles: EtapeVisuelle[] = etapesActuelles.map((e, i) => ({
    cle: e.cle,
    libelle: nomEtape[e.cle],
    nombre: e.nombre,
    taux: i === 0 ? null : lesPassages[i - 1].taux,
    perdus: i === 0 ? null : lesPassages[i - 1].perdus,
    conseil: conseilEtape[e.cle],
    faible: faible !== null && faible.vers === e.cle,
    origine: i === 0 ? (actuel.visiteurs === null ? t("À saisir ci-dessous") : t("Saisi à la main")) : undefined,
  }));

  const cac = (i: IndicateursMois) => moyenne(i.depensesMarketing, i.nouveauxClients);
  const retention = (i: IndicateursMois) => pourcentage(i.clientsRevenus, i.clientsActifsMoisPrecedent);
  const conversion = (i: IndicateursMois) => pourcentage(i.nouveauxClients, i.visiteurs !== null && i.visiteurs > 0 ? i.visiteurs : i.leadsCrees);
  const ratio = ratioValeurCac(valeurClient.valeurMoyenne, cac(actuel));
  const verdict = verdictValeurCac(ratio);
  const valeurSurMargeClient = valeurSurMarge(valeurClient.valeurMoyenne, valeurClient.marge.tauxMarge);
  const ratioMarge = ratioValeurCac(valeurSurMargeClient, cac(actuel));

  const libelleMois = new Intl.DateTimeFormat(t.locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${mois}-15T12:00:00Z`));
  const peutAvancer = moisSuivant(mois) <= courant;
  const vide = actuel.commandes === 0 && actuel.leadsCrees === 0;

  // Base du simulateur : seulement quand le mois permet de calculer (visiteurs saisis, au moins un client, un panier moyen).
  const tauxBase = actuel.visiteurs !== null && actuel.visiteurs > 0 ? (actuel.nouveauxClients / actuel.visiteurs) * 100 : null;
  const baseSimulation =
    tauxBase !== null && actuel.nouveauxClients > 0 && actuel.panierMoyen !== null
      ? { visiteurs: actuel.visiteurs as number, tauxConversion: Math.round(tauxBase * 10) / 10, panierMoyen: actuel.panierMoyen, depensesMarketing: actuel.depensesMarketing ?? 0, valeurClient: valeurClient.valeurMoyenne, nouveauxClients: actuel.nouveauxClients, chiffreAffaires: actuel.nouveauxClients * actuel.panierMoyen }
      : null;

  return (
    <div className="flex max-w-4xl flex-col gap-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ChartNoAxesCombined className="size-5" aria-hidden />
          <h1 className="text-2xl font-semibold tracking-tight">{t("Indicateurs commerciaux")}</h1>
        </div>
        <nav aria-label={t("Choisir le mois")} className="flex items-center gap-1 text-sm">
          <Link href={`/app/indicateurs?mois=${moisPrecedent(mois)}`} className="rounded-lg border p-2 transition-colors hover:bg-muted" aria-label={t("Mois précédent")}>
            <ArrowLeft className="size-4" aria-hidden />
          </Link>
          <span className="min-w-36 px-3 text-center font-medium capitalize">{libelleMois}</span>
          {peutAvancer ? (
            <Link href={`/app/indicateurs?mois=${moisSuivant(mois)}`} className="rounded-lg border p-2 transition-colors hover:bg-muted" aria-label={t("Mois suivant")}>
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          ) : (
            <span className="rounded-lg border p-2 opacity-40" aria-hidden>
              <ArrowRight className="size-4" />
            </span>
          )}
        </nav>
      </div>
      <p className="-mt-4 text-sm text-muted-foreground">{t("Calculés à partir de vos leads, de vos clients et de vos factures (jamais celles qui sont annulées), et comparés au mois précédent. Chiffre d'affaires hors taxe.")}</p>

      {vide ? <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">{t("Aucun lead ni facture ce mois-ci : les indicateurs se rempliront dès que l'activité sera enregistrée.")}</p> : null}

      <Section id="titre-evolution" titre={t("L'évolution sur 12 mois")} Icone={TrendingUp} couleur="bg-primary/10 text-primary">
        <Card className="p-4">
          <GraphiqueEvolution serie={serie} moisAffiche={mois} />
        </Card>
      </Section>

      <Section id="titre-entonnoir" titre={t("L'entonnoir du mois")} Icone={Funnel} couleur="bg-primary/10 text-primary">
        <EntonnoirVisuel key={mois} etapes={etapesVisuelles} />
        {faible ? (
          <p className="flex items-start gap-2 text-sm">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
            <span>{t("C'est entre « {de} » et « {vers} » que vous perdez le plus de monde ({taux} passent).", { de: nomEtape[faible.de], vers: nomEtape[faible.vers], taux: pct(faible.taux) })}</span>
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">{t("Les étapes comptent ce qui s'est passé pendant le mois, pas forcément les mêmes personnes d'une étape à l'autre : lisez-les comme un ordre de grandeur.")}</p>
      </Section>

      <Section id="titre-ventes" titre={t("Les ventes")} Icone={ShoppingBag} couleur="bg-primary/10 text-primary">
        <div className="grid gap-3 sm:grid-cols-4">
          <CarteIndicateur libelle={t("Chiffre d'affaires")} valeur={fcfa(actuel.chiffreAffaires)} variationPct={variation(actuel.chiffreAffaires, precedent.chiffreAffaires)} formule={t("Somme des factures émises ce mois-ci, hors taxe, sans les annulées.")} conseil={t("Plus de clients, un panier plus élevé, ou des clients qui reviennent.")} />
          <CarteIndicateur libelle={t("Commandes (factures émises)")} valeur={nb(actuel.commandes)} variationPct={variation(actuel.commandes, precedent.commandes)} formule={t("Nombre de factures émises ce mois-ci.")} conseil={t("Relancez les devis restés sans réponse : ce sont des ventes presque faites.")} />
          <CarteIndicateur libelle={t("Panier moyen")} valeur={fcfa(actuel.panierMoyen)} aide={t("Chiffre d'affaires ÷ commandes")} variationPct={variation(actuel.panierMoyen, precedent.panierMoyen)} formule={t("Chiffre d'affaires ÷ nombre de commandes.")} conseil={t("Produits complémentaires, offres groupées, livraison offerte à partir d'un montant.")} />
          <CarteIndicateur
            libelle={t("Taux de conversion")}
            valeur={pct(conversion(actuel))}
            aide={actuel.visiteurs !== null && actuel.visiteurs > 0 ? t("Nouveaux clients ÷ visiteurs") : t("Nouveaux clients ÷ leads (saisissez les visiteurs pour un calcul plus juste)")}
            variationPct={variation(conversion(actuel), conversion(precedent))}
            formule={t("Nouveaux clients ÷ visiteurs × 100 (÷ leads si les visiteurs ne sont pas saisis).")}
            conseil={t("Répondre plus vite, relancer, montrer des avis clients, simplifier le paiement.")}
          />
        </div>
      </Section>

      <Section id="titre-fidelite" titre={t("La fidélité")} Icone={Repeat} couleur="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
        <div className="grid gap-3 sm:grid-cols-3">
          <CarteIndicateur accent="vert" libelle={t("Clients actifs")} valeur={nb(actuel.clientsActifs)} aide={t("Clients facturés ce mois-ci")} variationPct={variation(actuel.clientsActifs, precedent.clientsActifs)} formule={t("Nombre de clients différents facturés ce mois-ci.")} conseil={t("Un message de suivi après chaque achat fait revenir : remerciement, conseils, demande d'avis.")} />
          <CarteIndicateur accent="vert" libelle={t("Nouveaux clients")} valeur={nb(actuel.nouveauxClients)} aide={t("Première facture ce mois-ci")} variationPct={variation(actuel.nouveauxClients, precedent.nouveauxClients)} formule={t("Clients dont la toute première facture date de ce mois-ci.")} conseil={t("Publicité ciblée, parrainage, page d'atterrissage avec une offre gratuite.")} />
          <CarteIndicateur accent="vert" libelle={t("Taux de rétention")} valeur={pct(retention(actuel))} aide={t("Clients du mois précédent qui ont racheté ce mois-ci")} variationPct={variation(retention(actuel), retention(precedent))} formule={t("Clients du mois précédent qui ont racheté ce mois-ci ÷ clients du mois précédent × 100.")} conseil={t("Séquence de fidélisation, parrainage, réactivation des clients inactifs depuis 60 à 90 jours.")} />
        </div>
      </Section>

      <Section id="titre-rentabilite" titre={t("La rentabilité")} Icone={PiggyBank} couleur="bg-amber-500/10 text-amber-700 dark:text-amber-400">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <CarteIndicateur accent="ambre" libelle={t("Dépenses de publicité")} valeur={fcfa(actuel.depensesMarketing)} aide={actuel.depensesMarketing === null ? t("À saisir ci-dessous") : t("Saisi à la main")} formule={t("Le chiffre que vous saisissez en bas de page.")} conseil={t("Mesurez chaque publicité : gardez celles qui apportent des clients, arrêtez les autres.")} />
          <CarteIndicateur accent="ambre" libelle={t("Coût d'un nouveau client (CAC)")} valeur={fcfa(cac(actuel))} aide={t("Publicité ÷ nouveaux clients")} variationPct={variation(cac(actuel), cac(precedent))} meilleurSiHausse={false} formule={t("Dépenses de publicité ÷ nombre de nouveaux clients.")} conseil={t("Meilleur ciblage, meilleure offre, plus de parrainage : un client qui en amène un autre ne coûte rien.")} />
          <CarteIndicateur accent="ambre" libelle={t("Marge brute (12 mois)")} valeur={valeurClient.marge.tauxMarge === null ? "—" : `${valeurClient.marge.tauxMarge.toString().replace(".", ",")} %`} aide={valeurClient.marge.tauxMarge === null ? t("Aucun produit avec un coût renseigné") : t("Calculée sur {couverture} % de vos ventes", { couverture: valeurClient.marge.couverture.toString().replace(".", ",") })} formule={t("(Prix de vente − coût du produit) ÷ prix de vente, sur les lignes de facture dont le produit a un coût moyen ou un prix d'achat renseigné. Les lignes sans coût connu ne sont jamais comptées.")} conseil={t("Renseignez le prix d'achat de vos produits pour couvrir toutes vos ventes ; relevez vos prix ou négociez vos achats si la marge est faible.")} />
          <CarteIndicateur accent="ambre" libelle={t("Valeur d'un client (12 mois)")} valeur={fcfa(valeurClient.valeurMoyenne)} aide={t("Chiffre d'affaires des 12 derniers mois ÷ clients")} formule={t("Chiffre d'affaires des 12 derniers mois ÷ nombre de clients différents.")} conseil={t("Faites racheter : suivi après achat, offres de retour, abonnements.")} />
        </div>
        <Card className={`gap-1 p-4 ${verdict === "SAIN" ? "border-emerald-600/30" : verdict === "SOUS_LA_REGLE" ? "border-amber-600/40" : ""}`}>
          <p className="flex items-center gap-2 text-sm font-medium">
            {verdict === "SAIN" ? <CircleCheck className="size-4 text-emerald-600" aria-hidden /> : verdict === "SOUS_LA_REGLE" ? <TriangleAlert className="size-4 text-amber-600" aria-hidden /> : null}
            {ratio === null ? t("Rapport valeur d'un client ÷ coût d'acquisition : à calculer") : t("Rapport valeur d'un client ÷ coût d'acquisition : {ratio}", { ratio: ratio.toString().replace(".", ",") })}
          </p>
          <p className="text-sm text-muted-foreground">
            {verdict === "SAIN"
              ? t("Activité saine : un client vous rapporte au moins 3 fois ce qu'il vous a coûté à trouver.")
              : verdict === "SOUS_LA_REGLE"
                ? t("Sous la règle des 3 : vous dépensez trop pour trouver vos clients, ou ils ne reviennent pas assez. Travaillez la fidélisation (suivi après achat, parrainage) et le coût de la publicité.")
                : t("Pour calculer ce rapport, saisissez vos dépenses de publicité du mois et vérifiez qu'au moins un nouveau client a été facturé.")}
          </p>
          {valeurSurMargeClient !== null ? (
            <p className="text-sm">
              {t("Sur la marge : un client vous rapporte environ {valeur} de marge brute en 12 mois", { valeur: fcfa(valeurSurMargeClient) })}
              {ratioMarge !== null ? ` — ${t("rapport avec le coût d'acquisition : {ratio}", { ratio: ratioMarge.toString().replace(".", ",") })}` : ""}.
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">{t("Le rapport principal ci-dessus est calculé sur le chiffre d'affaires ; la ligne « sur la marge » tient compte du coût de vos produits quand il est renseigné.")}</p>
        </Card>
      </Section>

      <Section id="titre-simulation" titre={t("Et si… ? Essayez des hypothèses")} Icone={FlaskConical} couleur="bg-primary/10 text-primary">
        <Card className="p-4">
          <Simulateur key={mois} base={baseSimulation} />
        </Card>
      </Section>

      <section aria-labelledby="titre-saisie">
        <Card className="gap-3 p-4">
          <h2 id="titre-saisie" className="text-sm font-medium">{t("Les deux chiffres que Vertex One ne peut pas deviner")}</h2>
          <FormulaireChiffres key={mois} mois={mois} visiteurs={actuel.visiteurs} depensesMarketing={actuel.depensesMarketing} />
        </Card>
      </section>
    </div>
  );
}
