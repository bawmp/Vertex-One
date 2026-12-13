import { m, traducteur } from "@/lib/i18n/catalogue";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { Users, UserPlus, UserCheck, Building2, Handshake, Receipt, FolderKanban, FileText, MessageSquare, Megaphone, FileSignature, Calculator, IdCard, Rocket, ShoppingCart, Package, Landmark, Wallet, BarChart3, Clock, ClipboardList, Repeat, CreditCard, Undo2, BookText, BookOpenText, BookMarked, BookCopy, Scale, Percent, LockKeyhole, Users2, FileSpreadsheet, PiggyBank, ShieldCheck, CalendarClock, LifeBuoy, ClipboardCheck, CalendarCheck, Briefcase, Mail, Send, KeyRound, Upload, Download, SlidersHorizontal, Warehouse, ScanBarcode, PackageCheck, Hourglass, Hash, Layers, Gift, Target, ArrowRightLeft } from "lucide-react";
import { db } from "@/db/client";
import { utilisateur, entreprise } from "@/db/schema";
import { recupererUtilisateurConnecte } from "@/lib/session";
import { peut, type Module, type SujetPermission } from "@/lib/permissions";
import { LogoEntreprise } from "@/components/logo-entreprise";
import { traduire } from "@/lib/i18n/traduire";
import { LangueProvider } from "@/lib/i18n/contexte";
import { traduireNav, traduireCategorie, traduireGroupe, regrouperParRubrique } from "@/lib/i18n/nav";
import { calculerEtatAbonnement } from "@/lib/abonnement/etat";
import { BanniereAbonnement } from "./banniere-abonnement";
import { NavLink, NavGroup } from "./nav-link";
import { BarreSuperieure } from "./barre-superieure";
import { BadgeMessagerie } from "./messagerie/badge-messagerie";
import { cleVapidPublique } from "@/lib/messagerie/push";
import { MenuCompte } from "./menu-compte";
import { adressePhoto } from "@/lib/rh/photo-affichage";
import { MenuParametres } from "./menu-parametres";
import { CadreSidebar } from "./cadre-sidebar";

type IconeComposant = React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
// module optionnel — un lien de sous-menu peut appartenir à un module
// différent de celui du parent (ex. le raccourci "Documents" sous CRM >
// Ventes reste gouverné par le module DOCUMENTS, pas CRM) ; absent, il
// hérite implicitement de la visibilité du groupe parent.
// reserveAdmin : certains liens (Shifts/Politiques de congé) sont gardés par
// une vérification de rôle directe dans la page elle-même, pas par un module
// de permission dédié (contrairement à Comptabilité, réservée à
// l'Administrateur via peut()) — reproduit ici le même filtre pour ne pas
// afficher un lien qui mènerait systématiquement à un écran d'accès refusé
// pour un Manager/Employé.
// ouvertEmploye : dans un module où l'Employé n'a qu'une part réduite (One People : sa fiche et ses rapports écrits), seuls les liens ainsi
// marqués lui sont montrés ; les autres liens du même module restent pour les Managers et l'Administrateur.
type LienMenu = { libelle: string; href: string; Icone: IconeComposant; module?: Module; reserveAdmin?: boolean; ouvertEmploye?: boolean };
type GroupeMenu = { categorie?: string; liens: LienMenu[] };
type ItemMenu =
  // module absent (ex. "Mon compte") : visible à tout utilisateur connecté,
  // aucune vérification peut() — un réglage personnel n'est jamais gouverné
  // par la matrice de permissions par module. reserveAdmin (ex. "Espace
  // personnel", Tranche 4) : même garde directe par rôle déjà utilisée pour
  // certains sous-liens (Shifts/Politiques de congé) — un espace privé de
  // l'Admin n'a pas de module de permission dédié.
  | { module?: Module; libelle: string; href: string; Icone: IconeComposant; groupes?: undefined; reserveAdmin?: boolean }
  // module optionnel ici : CRM a un seul module qui gouverne tout le groupe
  // (les liens y ajoutent le leur seulement pour un raccourci ponctuel vers
  // un module différent, ex. Documents/Campagnes). FACO n'a pas de module
  // unique équivalent — Facturation/Achats/Produits/Comptabilité sont 4
  // permissions distinctes avec des visibilités différentes par rôle (ex.
  // Comptabilité réservée à l'Administrateur) — donc chaque lien porte le
  // sien et l'entrée n'est visible que si au moins un lien l'est (voir
  // menuVisible ci-dessous).
  | { module?: Module; libelle: string; href?: undefined; hrefAccueil?: string; Icone: IconeComposant; groupes: GroupeMenu[] };

// CRM reste un seul module dans la sidebar, avec ses entités regroupées en
// sous-menu — exactement comme les onglets d'un même module dans Zoho CRM,
// jamais éclatées en items racine séparés (retour utilisateur, 2026-09-06 :
// "CRM c'est tout un module, vous ne pouvez pas tout mélanger, ça rend la
// navigation touffue"). Les entités sont elles-mêmes rangées par catégorie
// (« Ventes ») comme dans la vraie arborescence Zoho CRM que l'utilisateur a
// listée intégralement (Ventes/Activités/Inventaire/Support/...) — seule la
// catégorie Ventes existe pour l'instant, les autres n'ont pas d'équivalent
// construit dans Vertex One (portée volontairement limitée à une
// réorganisation de la nav, pas à la construction de nouveaux modules).
const MODULES_MENU: ItemMenu[] = [
  {
    module: "CRM",
    libelle: m("One CRM"),
    hrefAccueil: "/app/crm",
    Icone: Users,
    groupes: [
      {
        categorie: "Ventes",
        liens: [
          { libelle: m("Leads"), href: "/app/leads", Icone: UserPlus },
          { libelle: m("Prospects qualifiés"), href: "/app/prospects", Icone: UserCheck },
          { libelle: m("Indicateurs"), href: "/app/indicateurs", Icone: BarChart3, reserveAdmin: true },
          { libelle: m("Contacts"), href: "/app/contacts", Icone: Users },
          { libelle: m("Comptes"), href: "/app/comptes", Icone: Building2 },
          { libelle: m("Deals"), href: "/app/deals", Icone: Handshake },
          // Raccourcis vers des modules qui existent déjà ailleurs dans la
          // sidebar (Documents du Palier 3, Campagnes au sein de Marketing du
          // Palier 6) — présents dans "Ventes" chez Zoho, donc dupliqués ici
          // plutôt que déplacés, pour ne retirer l'accès direct à personne
          // (retour utilisateur, 2026-09-06).
          { libelle: m("One Docs"), href: "/app/documents", Icone: FileText, module: "DOCUMENTS" },
          { libelle: m("Campagnes"), href: "/app/marketing", Icone: Megaphone, module: "MARKETING" },
        ],
      },
    ],
  },
  // FACO regroupe l'équivalent Zoho Books de Vertex One sous une seule entrée
  // à liste déroulante, comme CRM regroupe Leads/Contacts/Comptes/Deals —
  // retour utilisateur du 2026-09-07 ("organise Books comme tu as organisé
  // CRM"), ces modules existaient jusque-là en items racine séparés. Les
  // catégories reprennent l'arborescence réelle de Zoho Books communiquée
  // par l'utilisateur (Articles/Ventes/Achats/Suivi des heures/Banque/
  // Comptable/Rapports/Documents), y compris "Suivi des heures" (échange du
  // 2026-09-07, "CONSTRUIT CELA") — Feuille de temps sur un Projet existant,
  // voir src/db/schema.ts (entreeTemps) et src/lib/actions/entree-temps.ts.
  // Plusieurs catégories pointent vers la même page qu'une autre (Comptable/Rapports →
  // /app/comptabilite, qui affiche à la fois le Plan comptable et le
  // Bilan/Compte de résultat) : même principe de raccourci dupliqué déjà
  // utilisé pour Documents/Campagnes sous CRM > Ventes, pour rester fidèle
  // aux intitulés attendus sans construire de nouvelle page. hrefAccueil
  // pointe vers /app/facturation (échange du 2026-09-07, "l'accueil de FACO
  // a un tableau de bord") : cette page héberge désormais un vrai tableau de
  // bord (src/app/app/facturation/tableau-de-bord.tsx) dont chaque section
  // vérifie sa propre permission — jamais une page entièrement verrouillée à
  // l'Administrateur comme /app/comptabilite l'est.
  {
    libelle: m("One Books"),
    hrefAccueil: "/app/facturation",
    Icone: Landmark,
    groupes: [
      {
        categorie: "Articles",
        liens: [{ libelle: m("Produits"), href: "/app/produits", Icone: Package, module: "PRODUITS" }],
      },
      {
        // Raccourcis Stock (priorité 4.4) : les écrans de gestion de stock, jusque-là
        // atteints seulement depuis la page Produits. Masqués avec le module PRODUITS.
        categorie: "Stock",
        liens: [
          { libelle: m("Dépôts"), href: "/app/produits/depots", Icone: Warehouse, module: "PRODUITS" },
          { libelle: m("Réapprovisionnement"), href: "/app/produits/reapprovisionnement", Icone: PackageCheck, module: "PRODUITS" },
          { libelle: m("Inventaire"), href: "/app/produits/inventaire", Icone: ClipboardCheck, module: "PRODUITS" },
          { libelle: m("Scanner"), href: "/app/produits/scanner", Icone: ScanBarcode, module: "PRODUITS" },
          { libelle: m("Péremptions"), href: "/app/produits/peremptions", Icone: Hourglass, module: "PRODUITS" },
          { libelle: m("Numéros de série"), href: "/app/produits/series", Icone: Hash, module: "PRODUITS" },
        ],
      },
      {
        // Les 8 onglets exacts de Zoho Books > Ventes (échange du
        // 2026-09-07) — tous sauf Clients pointent vers une ancre d'une
        // section de /app/facturation (une seule page qui liste tous les
        // documents Ventes, pas une page dédiée par type de document, voir
        // src/app/app/facturation/page.tsx). "Paiements reçus"/"Factures
        // d'avoir" (tables paiement/avoirFacture, déjà construites au
        // Palier 1 mais jusque-là seulement visibles depuis la fiche
        // Facture) gagnent ici leur première liste agrégée dédiée.
        categorie: "Ventes",
        liens: [
          // Raccourci vers un module qui existe déjà ailleurs dans la
          // sidebar (Contacts, sous CRM) — Zoho Books a ses propres
          // "Clients", dupliqué ici plutôt que déplacé, même principe que
          // Documents/Campagnes sous CRM > Ventes.
          { libelle: m("Clients"), href: "/app/contacts", Icone: Users, module: "CRM" },
          { libelle: m("Devis"), href: "/app/facturation#devis", Icone: FileText, module: "FACTURATION" },
          { libelle: m("Commandes client"), href: "/app/facturation#commandes-client", Icone: ClipboardList, module: "FACTURATION" },
          { libelle: m("Factures"), href: "/app/facturation#factures", Icone: Receipt, module: "FACTURATION" },
          { libelle: m("Tickets de vente"), href: "/app/facturation#tickets-de-vente", Icone: Wallet, module: "FACTURATION" },
          { libelle: m("Factures périodiques"), href: "/app/facturation#factures-periodiques", Icone: Repeat, module: "FACTURATION" },
          { libelle: m("Paiements reçus"), href: "/app/facturation#paiements-recus", Icone: CreditCard, module: "FACTURATION" },
          { libelle: m("Factures d'avoir"), href: "/app/facturation#factures-avoir", Icone: Undo2, module: "FACTURATION" },
        ],
      },
      {
        // 6 des 8 onglets Zoho Books > Achats (échange du 2026-09-07) — tous
        // pointent vers une ancre de /app/achats (même patron que Ventes ci-
        // dessus). "Dépenses périodiques" et "Factures fournisseurs
        // périodiques" n'ont pas d'équivalent construit (pas de récurrence
        // achats, contrairement à factureRecurrente côté Ventes) — omis ici
        // plutôt qu'un lien mort, voir docs/crm-roadmap-post-commercialisation.md.
        categorie: "Achats",
        liens: [
          { libelle: m("Dépenses"), href: "/app/achats#depenses", Icone: ShoppingCart, module: "ACHATS" },
          { libelle: m("Bons de commande"), href: "/app/achats#bons-de-commande", Icone: ClipboardList, module: "ACHATS" },
          { libelle: m("Factures fournisseurs"), href: "/app/achats#factures-fournisseurs", Icone: FileText, module: "ACHATS" },
          { libelle: m("Paiements effectués"), href: "/app/achats#paiements-effectues", Icone: CreditCard, module: "ACHATS" },
          { libelle: m("Avoirs fournisseur"), href: "/app/achats#avoirs-fournisseur", Icone: Undo2, module: "ACHATS" },
          { libelle: m("Fournisseurs"), href: "/app/achats#fournisseurs", Icone: UserPlus, module: "ACHATS" },
        ],
      },
      // Suivi des heures (échange du 2026-09-07) — anciennement omis faute
      // de page équivalente, désormais construit : une entrée de temps sur
      // un Projet (module PROJETS existant), facturable sur une vraie
      // Facture. "Projets" est un raccourci vers le module qui existe déjà
      // en item racine séparé, même principe que Clients ci-dessus.
      {
        categorie: "Suivi des heures",
        liens: [
          { libelle: m("One Projects"), href: "/app/projets", Icone: FolderKanban, module: "PROJETS" },
          { libelle: m("Feuille de temps"), href: "/app/projets/feuille-temps", Icone: Clock, module: "PROJETS" },
        ],
      },
      {
        categorie: "Banque",
        liens: [{ libelle: m("Rapprochement bancaire"), href: "/app/comptabilite/rapprochement", Icone: Wallet, module: "COMPTABILITE" }],
      },
      // 5 des 6 onglets Zoho Books > Comptable (échange du 2026-09-07) —
      // seuls "Mise à jour en bloc"/"Ajustements de la devise" restent sans
      // équivalent (devise unique XAF, pas de multi-devise). "Journal" et
      // "Verrouillage" pointent vers des sections de /app/comptabilite ;
      // "Journaux manuels"/"Plan comptable"/"Budgets" sont des pages dédiées
      // — voir docs/crm-roadmap-post-commercialisation.md.
      {
        categorie: "Comptable",
        liens: [
          { libelle: m("Journal"), href: "/app/comptabilite#journal", Icone: Calculator, module: "COMPTABILITE" },
          { libelle: m("Grand livre"), href: "/app/comptabilite/livres?vue=grand-livre", Icone: BookMarked, module: "COMPTABILITE" },
          { libelle: m("Balance"), href: "/app/comptabilite/livres?vue=balance", Icone: Scale, module: "COMPTABILITE" },
          { libelle: m("Journaux par période"), href: "/app/comptabilite/livres?vue=journaux", Icone: BookCopy, module: "COMPTABILITE" },
          { libelle: m("Journaux manuels"), href: "/app/comptabilite/journaux-manuels", Icone: BookOpenText, module: "COMPTABILITE" },
          { libelle: m("Régularisations"), href: "/app/comptabilite/regularisations", Icone: CalendarClock, module: "COMPTABILITE" },
          { libelle: m("Immobilisations"), href: "/app/comptabilite/immobilisations", Icone: Building2, module: "COMPTABILITE" },
          { libelle: m("États financiers"), href: "/app/comptabilite/etats", Icone: FileSpreadsheet, module: "COMPTABILITE" },
          { libelle: m("Clients et fournisseurs"), href: "/app/comptabilite/tiers", Icone: Users2, module: "COMPTABILITE" },
          { libelle: m("Déclaration de TVA"), href: "/app/comptabilite/tva", Icone: Percent, module: "COMPTABILITE" },
          { libelle: m("Déclarations fiscales"), href: "/app/comptabilite/declarations", Icone: CalendarCheck, module: "COMPTABILITE" },
          { libelle: m("Plan comptable"), href: "/app/comptabilite/plan-comptable", Icone: BookText, module: "COMPTABILITE" },
          { libelle: m("Budgets"), href: "/app/comptabilite/budgets", Icone: PiggyBank, module: "COMPTABILITE" },
          { libelle: m("Comptabilité analytique"), href: "/app/comptabilite/analytique", Icone: Layers, module: "COMPTABILITE" },
          { libelle: m("Clôture d'exercice"), href: "/app/comptabilite/cloture", Icone: LockKeyhole, module: "COMPTABILITE" },
          { libelle: m("Verrouillage"), href: "/app/comptabilite#verrouillage", Icone: ShieldCheck, module: "COMPTABILITE" },
        ],
      },
      {
        categorie: "Rapports",
        liens: [{ libelle: m("Bilan & résultat"), href: "/app/comptabilite", Icone: BarChart3, module: "COMPTABILITE" }],
      },
      {
        categorie: "Documents",
        liens: [{ libelle: m("Documents financiers"), href: "/app/comptabilite/documents", Icone: FileText, module: "COMPTABILITE" }],
      },
    ],
  },
  { module: "PROJETS", libelle: m("One Projects"), href: "/app/projets", Icone: FolderKanban },
  { module: "DOCUMENTS", libelle: m("One Docs"), href: "/app/documents", Icone: FileText },
  { module: "MESSAGERIE", libelle: m("One Chat"), href: "/app/messagerie", Icone: MessageSquare },
  { module: "ANNONCES", libelle: m("One Announcements"), href: "/app/annonces", Icone: Megaphone },
  { module: "SIGNATURE", libelle: m("One Sign"), href: "/app/signatures", Icone: FileSignature },
  // RH regroupe l'équivalent Zoho People de Vertex One sous une seule entrée
  // à liste déroulante, comme CRM/FACO — retour utilisateur ("organise le RH
  // comme tu as organisé CRM et FACO"), le module existait jusque-là en item
  // racine unique. Catégories alignées sur les vraies zones Zoho People
  // (Attendance/Leave/Cases/Surveys/Reports) telles qu'identifiées pendant la
  // construction du module (voir docs/crm-roadmap-post-commercialisation.md,
  // sections 18-26) — un seul module RH gouverne toute l'entrée (comme CRM),
  // portée/visibilité déjà uniformes sur tout le module. hrefAccueil pointe
  // vers /app/rh, qui reste le tableau de bord (demandes en attente, dossiers
  // d'équipe) — les catégories ci-dessous ne répètent donc pas ce contenu,
  // seulement les pages dédiées qui existent en plus.
  {
    module: "RH",
    libelle: m("One People"),
    hrefAccueil: "/app/rh",
    Icone: IdCard,
    groupes: [
      {
        categorie: "Présence",
        liens: [{ libelle: m("Shifts"), href: "/app/rh/shifts", Icone: Clock, reserveAdmin: true }],
      },
      {
        categorie: "Missions",
        liens: [{ libelle: m("Missions"), href: "/app/rh/missions", Icone: Target, ouvertEmploye: true }],
      },
      {
        categorie: "Groupe",
        liens: [{ libelle: m("Transferts d'employés"), href: "/app/rh/transferts", Icone: ArrowRightLeft, reserveAdmin: true }],
      },
      {
        categorie: "Congés",
        liens: [{ libelle: m("Politiques de congé"), href: "/app/rh/politiques-conges", Icone: CalendarClock, reserveAdmin: true }],
      },
      {
        categorie: "Paie",
        liens: [{ libelle: m("Primes"), href: "/app/rh/primes", Icone: Gift, reserveAdmin: true }],
      },
      {
        categorie: "Assistance",
        liens: [{ libelle: m("Tickets RH"), href: "/app/rh/tickets", Icone: LifeBuoy }],
      },
      {
        categorie: "Sondages",
        liens: [{ libelle: m("Sondages"), href: "/app/rh/sondages", Icone: ClipboardCheck }],
      },
      {
        categorie: "Rapports",
        liens: [
          { libelle: m("Rapports RH"), href: "/app/rh/rapports", Icone: BarChart3 },
          { libelle: m("Rapports écrits"), href: "/app/rh/rapports-ecrits", Icone: FileText, ouvertEmploye: true },
        ],
      },
    ],
  },
  { module: "MARKETING", libelle: m("One Marketing"), href: "/app/marketing", Icone: Rocket },
  // Booking (échange du 2026-09-13, addon à la carte comme Marketing) — item
  // racine plat, pas de regroupement en sous-menu pour ce v1 (portée assez
  // restreinte pour rester une seule entrée, comme Projets/Documents) ; les
  // pages Services/Personnel/Paramètres restent atteignables depuis l'accueil
  // /app/reservations lui-même.
  { module: "RESERVATIONS", libelle: m("One Bookings"), href: "/app/reservations", Icone: CalendarCheck },
  // Recrutement (échange du 2026-09-13, addon à la carte comme
  // Marketing/Réservations) — item racine plat, même raisonnement que
  // Réservations pour ce v1.
  { module: "RECRUTEMENT", libelle: m("One Recruit"), href: "/app/recrutement", Icone: Briefcase },
  // Assistance client (échange du 2026-09-13, addon à la carte) — item
  // racine plat, même raisonnement que Réservations/Recrutement. Ne
  // gouverne que le côté agent (/app/support) ; le portail (/portail)
  // n'apparaît jamais dans cette sidebar, réservé au rôle CLIENT.
  { module: "SUPPORT", libelle: m("One Desk"), href: "/app/support", Icone: LifeBuoy },
  // One Form (addon à la carte) — item racine plat, même raisonnement que
  // Réservations/Recrutement/Assistance client.
  { module: "ONE_FORM", libelle: m("One Form"), href: "/app/one-form", Icone: ClipboardList },
  // One Vault (addon à la carte) — item racine plat, même raisonnement que
  // One Form/Réservations/Recrutement/Assistance client.
  { module: "ONE_VAULT", libelle: m("One Vault"), href: "/app/one-vault", Icone: KeyRound },
];

// Paramètres (2026-09-20) : sorti de la barre latérale, il vit désormais dans le
// menu de la barre supérieure (menu-parametres.tsx) — mêmes liens, toujours
// filtrés côté serveur par peut() ; chaque page garde sa propre vérification.
// "Mon compte" et "Espace personnel" (réservé à l'Administrateur, gardé par la
// page elle-même) sont dans le menu du compte (menu-compte.tsx).
const LIENS_PARAMETRES: { libelle: string; href: string; Icone: IconeComposant }[] = [
  { libelle: m("Entreprise"), href: "/app/parametres/entreprise", Icone: Building2 },
  { libelle: m("Équipe"), href: "/app/parametres/equipe", Icone: Users },
  { libelle: m("Modèles d'email"), href: "/app/parametres/modeles-email", Icone: Mail },
  { libelle: m("Emails envoyés"), href: "/app/parametres/emails-envoyes", Icone: Send },
  { libelle: m("Relance des prospects"), href: "/app/parametres/relance-prospects", Icone: Repeat },
  { libelle: m("Bienvenue des nouveaux leads"), href: "/app/parametres/bienvenue", Icone: Mail },
  { libelle: m("Paiement Mobile Money"), href: "/app/parametres/paiement-mobile-money", Icone: Wallet },
  { libelle: m("Champs personnalisés (Contact)"), href: "/app/parametres/champs-contact", Icone: SlidersHorizontal },
  { libelle: m("Importer des données"), href: "/app/parametres/import", Icone: Upload },
  { libelle: m("Exporter mes données"), href: "/app/parametres/export", Icone: Download },
  { libelle: m("Intégrations"), href: "/app/parametres/integrations", Icone: KeyRound },
  { libelle: m("Abonnement"), href: "/app/parametres/abonnement", Icone: CreditCard },
];

// Un item plat, ou groupé avec un module unifiant (CRM), reste gouverné par
// ce seul module. Un item groupé sans module unique (FACO) n'est visible que
// si au moins un de ses liens l'est. Un item sans module (ex. "Mon compte")
// est toujours visible à un utilisateur connecté. Exporté pour réutilisation
// sur /app/mon-compte (réordonnancement personnel, Tranche 3) — même liste
// que celle affichée dans la sidebar, jamais recalculée différemment.
export function itemMenuVisible(sujet: SujetPermission, item: ItemMenu): boolean {
  if (!item.groupes) {
    if (item.reserveAdmin && (typeof sujet === "string" ? sujet : sujet.role) !== "ADMIN") return false;
    return !item.module || peut(sujet, item.module, "VOIR");
  }
  if (item.module) return peut(sujet, item.module, "VOIR");
  return item.groupes.some((groupe) => groupe.liens.some((lien) => lien.module && peut(sujet, lien.module, "VOIR")));
}

export function libellesMenuVisibles(sujet: SujetPermission): string[] {
  return MODULES_MENU.filter((item) => itemMenuVisible(sujet, item)).map((item) => item.libelle);
}

// Deuxième vérification de session, indépendante de proxy.ts (défense en
// profondeur — voir docs/palier-0-*, section 7 : le serveur ne fait jamais
// confiance à ce que le navigateur prétend, uniquement à sa propre session.
export default async function LayoutApp({ children }: { children: React.ReactNode }) {
  const utilisateurConnecte = await recupererUtilisateurConnecte();
  if (!utilisateurConnecte) redirect("/connexion");

  const menuVisible = MODULES_MENU.filter((item) => itemMenuVisible(utilisateurConnecte, item));

  // Réorganisation personnelle de la sidebar (Tranche 3, 2026-09-13) — la clé
  // stable est item.libelle (français, toujours présent, déjà utilisé comme
  // React key ci-dessous) plutôt qu'un identifiant de module : FACO et "Mon
  // compte" n'ont pas de `module` unique. Array.prototype.sort est stable
  // (garanti depuis ES2019) : deux entrées absentes de l'ordre enregistré
  // (indexOf === -1) gardent leur ordre relatif d'origine, toujours en fin de
  // liste — un nouveau module ajouté après coup n'est donc jamais masqué.
  const ordrePersonnel = utilisateurConnecte.ordreModules;
  const menuOrdonne = ordrePersonnel
    ? [...menuVisible].sort((a, b) => {
        const iA = ordrePersonnel.indexOf(a.libelle);
        const iB = ordrePersonnel.indexOf(b.libelle);
        if (iA === -1 && iB === -1) return 0;
        if (iA === -1) return 1;
        if (iB === -1) return -1;
        return iA - iB;
      })
    : menuVisible;

  const t = traduire(utilisateurConnecte.langue);
  const tp = traducteur(utilisateurConnecte.langue); // libellés des sous-menus (catalogue de phrases)

  // Une seule requête jointe plutôt que deux round-trips séparés — ce layout
  // s'exécute à chaque navigation complète vers /app/*, et CLAUDE.md
  // documente déjà la sensibilité de ce projet à la latence Neon : un
  // round-trip de moins ici compte réellement (cf. le test E2E palier-0 qui
  // a dépassé son budget de 60s après l'ajout d'un deuxième round-trip
  // parallèle). Table utilisateur en RLS permissive (Better-Auth) et
  // entreprise sans RLS — lecture directe sans avecEntreprise(), cohérent
  // avec le reste du produit (voir CLAUDE.md).
  const [ligne] = await db
    .select({
      nomComplet: utilisateur.nomComplet,
      email: utilisateur.email,
      photoCle: utilisateur.photoCleStockage,
      entrepriseNom: entreprise.nom,
      logoCleStockage: entreprise.logoCleStockage,
      couleurMarque: entreprise.couleurMarque,
      statutAbonnement: entreprise.statutAbonnement,
      essaiFinLe: entreprise.essaiFinLe,
      abonnementEcheanceLe: entreprise.abonnementEcheanceLe,
    })
    .from(utilisateur)
    .innerJoin(entreprise, eq(entreprise.id, utilisateur.entrepriseId))
    .where(eq(utilisateur.id, utilisateurConnecte.utilisateurId));

  // Abonnement plat 25 000 FCFA/mois (2026-09-14) — un tenant suspendu ne
  // voit jamais la sidebar/le contenu, redirigé vers une page hors de
  // /app/* (pour ne jamais être elle-même interceptée par cette même
  // redirection). En dehors de la suspension, une bannière non bloquante
  // prévient d'une échéance proche, jamais dans la sidebar elle-même.
  if (ligne?.statutAbonnement === "suspendu") redirect("/abonnement-expire");
  const { evenement } = ligne ? calculerEtatAbonnement({ essaiFinLe: ligne.essaiFinLe, abonnementEcheanceLe: ligne.abonnementEcheanceLe }, new Date()) : { evenement: null };

  // Personnalisation (échange du 2026-09-13) — surcharge --primary et les
  // jetons propres à la sidebar (--sidebar-primary/--sidebar-ring),
  // volontairement découplés de --primary dans globals.css (barre latérale
  // toujours sombre, indépendante du mode clair/sombre) : sans surcharger
  // les deux, la couleur de marque n'apparaîtrait que dans le contenu,
  // jamais dans l'accent de la sidebar.
  const styleMarque = ligne?.couleurMarque
    ? ({ "--primary": ligne.couleurMarque, "--sidebar-primary": ligne.couleurMarque, "--sidebar-ring": ligne.couleurMarque, "--ring": ligne.couleurMarque } as React.CSSProperties)
    : undefined;

  const rendreItem = (item: ItemMenu) =>
    item.groupes ? (
      <NavGroup
        key={item.libelle}
        libelle={traduireNav(item.libelle, t)}
        icone={<item.Icone className="size-4 shrink-0" aria-hidden />}
        hrefAccueil={item.hrefAccueil}
        groupes={item.groupes
          .map((groupe) => ({
            categorie: groupe.categorie ? traduireCategorie(groupe.categorie, t) : groupe.categorie,
            liens: groupe.liens
              .filter((lien) => (!lien.module || peut(utilisateurConnecte, lien.module, "VOIR")) && (!lien.reserveAdmin || utilisateurConnecte.role === "ADMIN") && (item.module !== "RH" || utilisateurConnecte.role !== "EMPLOYE" || lien.ouvertEmploye))
              .map((lien) => ({
                href: lien.href,
                libelle: tp(lien.libelle),
                icone: <lien.Icone className="size-3.5 shrink-0" aria-hidden />,
              })),
          }))
          // Un lien réservé à l'Administrateur (Shifts/Politiques de congé) peut
          // être le seul de sa catégorie — sans ce filtre, un Manager/Employé
          // verrait un en-tête de catégorie ("Présence", "Congés") sans aucun
          // lien dessous.
          .filter((groupe) => groupe.liens.length > 0)}
      />
    ) : (
      <NavLink key={item.href} href={item.href}>
        <item.Icone className="size-4 shrink-0" aria-hidden />
        {traduireNav(item.libelle, t)}
        {item.module === "MESSAGERIE" ? <BadgeMessagerie clePublique={cleVapidPublique()} /> : null}
      </NavLink>
    );

  const liensParametres = peut(utilisateurConnecte, "PARAMETRES", "VOIR")
    ? LIENS_PARAMETRES.map((lien) => ({ href: lien.href, libelle: tp(lien.libelle), icone: <lien.Icone className="size-4" aria-hidden /> }))
    : [];

  return (
    <LangueProvider dictionnaire={t} langue={utilisateurConnecte.langue ?? "fr"}>
    <div className="flex min-h-screen flex-col bg-background md:flex-row" style={styleMarque}>
      <CadreSidebar>
        <LogoEntreprise taille="panneau" entrepriseId={utilisateurConnecte.entrepriseId} logoCleStockage={ligne?.logoCleStockage ?? null} nomEntreprise={ligne?.entrepriseNom} />
        <p className="mb-4 mt-1.5 truncate px-1 text-center text-sm font-medium text-sidebar-foreground/80">{ligne?.entrepriseNom}</p>

        <p className="mb-1 px-2.5 text-xs font-medium uppercase tracking-wide text-sidebar-foreground/40">
          {utilisateurConnecte.role}
        </p>

        <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pb-2">
          {regrouperParRubrique(menuOrdonne, (item) => item.libelle).map(({ cle, elements }) => (
            <div key={cle} className="flex flex-col gap-0.5">
              <p className="mb-0.5 mt-4 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/45 first:mt-1">{traduireGroupe(cle, t)}</p>
              {elements.map(rendreItem)}
            </div>
          ))}
        </div>
      </CadreSidebar>

      <div className="flex min-w-0 flex-1 flex-col">
        <BarreSuperieure nomEntreprise={ligne?.entrepriseNom}>
          {liensParametres.length > 0 ? <MenuParametres liens={liensParametres} /> : null}
          <MenuCompte
            nom={ligne?.nomComplet ?? utilisateurConnecte.role}
            email={ligne?.email ?? ""}
            photo={adressePhoto("utilisateur", utilisateurConnecte.utilisateurId, ligne?.photoCle ?? null)}
            photoVersion={ligne?.photoCle ?? ""}
            role={utilisateurConnecte.role}
            langue={utilisateurConnecte.langue}
            afficherEspacePersonnel={utilisateurConnecte.role === "ADMIN"}
          />
        </BarreSuperieure>
        <main className="min-w-0 flex-1 overflow-x-clip p-4 pb-24 sm:p-6 sm:pb-24 md:p-8">
          <div className="mx-auto flex max-w-6xl flex-col gap-4">
            {evenement && ligne ? (
              <BanniereAbonnement evenement={evenement} essaiFinLe={ligne.essaiFinLe} abonnementEcheanceLe={ligne.abonnementEcheanceLe} />
            ) : null}
            {children}
          </div>
        </main>
      </div>
    </div>
    </LangueProvider>
  );
}
