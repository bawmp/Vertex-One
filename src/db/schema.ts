import {
  pgTable,
  pgEnum,
  pgPolicy,
  text,
  timestamp,
  date,
  time,
  json,
  boolean,
  integer,
  numeric,
  uniqueIndex,
  index,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import type { RegleAssignation } from "@/lib/api-externe/assignation-regle";
import { sql } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";

// Palier 0 — voir docs/palier-0-roles-permissions-specification-technique.md
//
// Chaque table métier portant entrepriseId reçoit une politique RLS
// "isolation_entreprise" : une session authentifiée (avecEntreprise() a
// positionné app.entreprise_id) ne voit et ne modifie jamais que les lignes
// de sa propre entreprise — current_setting(..., true) renvoie NULL plutôt
// que d'échouer quand la variable n'est pas positionnée. Voir section 6 et
// CLAUDE.md. La table "invitation" a en plus une politique de lecture
// permissive pour le seul cas anonyme légitime : accepterInvitation()
// recherche une ligne par jeton avant qu'une session n'existe.

export const roleSysteme = pgEnum("role_systeme", ["ADMIN", "MANAGER", "EMPLOYE", "CLIENT", "COMPTABLE"]);
export const statutUtilisateur = pgEnum("statut_utilisateur", ["ACTIF", "INVITE", "DESACTIVE", "SUPPRIME"]);
export const statutDomaineEmail = pgEnum("statut_domaine_email", [
  "SOUS_DOMAINE_VERTEX", // contact@nomentreprise.vertexone.app — actif immédiatement
  "EN_ATTENTE_DNS", // domaine propre saisi, en attente de vérification
  "VERIFIE", // domaine propre actif
]);

// Palier 1 — voir docs/palier-1-crm-facturation-specification-technique.md
export const statutDevis = pgEnum("statut_devis", ["BROUILLON", "ENVOYE", "ACCEPTE", "REFUSE", "EXPIRE"]);
export const statutFacture = pgEnum("statut_facture", [
  "EMISE",
  "PARTIELLEMENT_PAYEE",
  "PAYEE",
  "EN_RETARD",
  "ANNULEE",
]);
export const moyenPaiement = pgEnum("moyen_paiement", [
  "orange_money",
  "mtn_momo",
  "especes",
  "virement",
  "manuel",
]);
export const typeModeleEmail = pgEnum("type_modele_email", [
  "ENVOI_DEVIS",
  "ENVOI_FACTURE",
  // One Recruit : email au candidat à chaque changement de statut de sa candidature (2026-10-11).
  "CANDIDATURE_EN_EXAMEN",
  "CANDIDATURE_ENTRETIEN",
  "CANDIDATURE_OFFRE",
  "CANDIDATURE_EMBAUCHE",
  "CANDIDATURE_REJETEE",
  // Messages écrits à la main à un client depuis sa fiche (2026-11-11) : le texte préremplit le formulaire « Écrire à… ».
  "MESSAGE_BASSIN",
  // Message au candidat d'une agence d'assistance visa : sa biométrie est disponible (2026-12-12).
  "MESSAGE_BIOMETRIE",
]);
export const statutTentativePaiement = pgEnum("statut_tentative_paiement", ["EN_ATTENTE", "CONFIRME", "ECHEC"]);

/**
 * Groupe d'entreprises / filiales (2026-09-15) — lien purement
 * organisationnel entre plusieurs `entreprise` par ailleurs totalement
 * indépendantes (données, abonnement, connexion — chacune garde tout ça
 * séparément, décision explicite de l'utilisateur). Pas de RLS ici,
 * volontaire et sûr : même statut que `entreprise` elle-même (voir son
 * commentaire) — cette table ne porte aucune donnée sensible, seulement un
 * nom, et n'est jamais lue autrement qu'avec un `groupeId` déjà connu.
 */
export const groupe = pgTable("groupe", {
  id: text("id").primaryKey().$defaultFn(() => createId()),
  nom: text("nom").notNull(),
  creeLe: timestamp("cree_le").notNull().defaultNow(),
});

/**
 * Jeton pour rattacher une nouvelle filiale à un groupe existant — même
 * logique que `invitation` (jeton aléatoire non devinable + expiration),
 * mais pas de RLS non plus : ni `groupe` ni cette table ne portent de
 * donnée sensible, seul le jeton lui-même (non énumérable) protège l'accès.
 */
export const invitationGroupe = pgTable("invitation_groupe", {
  id: text("id").primaryKey().$defaultFn(() => createId()),
  groupeId: text("groupe_id")
    .notNull()
    .references(() => groupe.id),
  jeton: text("jeton").notNull().unique(),
  expireLe: timestamp("expire_le").notNull(),
  utiliseeLe: timestamp("utilisee_le"),
  creeLe: timestamp("cree_le").notNull().defaultNow(),
});

export const entreprise = pgTable("entreprise", {
  id: text("id").primaryKey().$defaultFn(() => createId()),
  nom: text("nom").notNull(),
  secteurProfil: text("secteur_profil").notNull(), // "agence" | "artisan" | "cabinet" | "immigration" | "commerce" | "generique"
  // Entreprise de produits (2026-11-02) : active le stock (suivi par produit, historique, inventaire, dépôts, valeur, alertes). Une entreprise
  // de services n'en voit rien. Choisie à l'inscription (secteur « Commerce ») ou dans Paramètres → Entreprise.
  gereStock: boolean("gere_stock").notNull().default(false),
  // Alertes de stock bas par email (2026-11-02, priorité 3.2) : activées par défaut, l'Administrateur peut les couper.
  alertesStockEmail: boolean("alertes_stock_email").notNull().default(true),
  // Au moins une boutique en ligne connectée automatiquement (2026-11-12) : le worker ne visite que ces entreprises, jamais un balayage complet.
  synchroBoutiqueActive: boolean("synchro_boutique_active").notNull().default(false),
  // Méthode de valorisation du stock (2026-11-02, priorité 3.8) : « CMUP » (coût moyen pondéré, par défaut) ou « FIFO » (premier entré, premier sorti).
  methodeValorisation: text("methode_valorisation").notNull().default("CMUP"),
  // Interdire la vente en rupture (priorité 1.4, 2026-11-02) : refuse un ticket de vente, une conversion de commande ou une acceptation de
  // devis par l'équipe quand le dépôt concerné n'a pas assez d'un produit suivi. Faux = stock négatif toléré, comme avant.
  bloquerVenteRupture: boolean("bloquer_vente_rupture").notNull().default(false),
  // Groupe (2026-09-15) — lien organisationnel optionnel vers d'autres
  // entreprises, aucun partage de données (voir le commentaire sur `groupe`).
  groupeId: text("groupe_id").references(() => groupe.id),
  planAbonnement: text("plan_abonnement").notNull().default("starter"), // starter | pro | business — non lu par la gestion d'accès depuis l'abonnement plat (2026-09-14), conservé sans être supprimé
  // Posé quand un message direct attend d'être notifié par email (2026-09-20) — évite au worker de balayer toutes
  // les entreprises : il ne traite que celles dont ce champ est renseigné et assez ancien.
  messagesANotifierDepuis: timestamp("messages_a_notifier_depuis"),
  statutAbonnement: text("statut_abonnement").notNull().default("essai"), // essai | actif | suspendu — désormais piloté par les dates ci-dessous (échange du 2026-09-14), voir src/lib/abonnement/etat.ts
  // Abonnement plat unique 25 000 FCFA/mois (2026-09-14) — remplace les
  // paliers/add-ons : essaiFinLe fixe la fin de l'essai gratuit de 14 jours ;
  // abonnementEcheanceLe est la prochaine date d'échéance de paiement (=
  // essaiFinLe tant qu'aucun paiement confirmé n'a eu lieu, puis reculée de
  // 30 jours à chaque paiement confirmé, voir prochaineEcheanceApresPaiement()).
  // La fin de la période de grâce (48h) se DÉDUIT en lecture
  // (abonnementEcheanceLe + 48h), jamais stockée — un seul endroit
  // (src/lib/abonnement/etat.ts) fait ce calcul, jamais dupliqué.
  // $defaultFn (pas juste un DEFAULT SQL) délibérément : creerEntreprise()
  // fixe toujours les deux explicitement à l'inscription, mais des dizaines
  // de tests insèrent une entreprise fictive minimale sans s'en soucier
  // (RLS/logique sans lien avec la facturation) — sans valeur par défaut
  // côté TypeScript, chacun de ces ~74 fichiers de test aurait dû être
  // modifié pour rien.
  essaiFinLe: timestamp("essai_fin_le")
    .notNull()
    .$defaultFn(() => new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)),
  abonnementEcheanceLe: timestamp("abonnement_echeance_le")
    .notNull()
    .$defaultFn(() => new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)),
  // Mémorise le dernier événement de rappel envoyé (ESSAI_J3/ESSAI_TERMINE/
  // ECHEANCE_J3/ECHEANCE_DEPASSEE/SUSPENDU) — évite de renvoyer le même email
  // chaque jour tant que la phase n'a pas changé (voir
  // src/worker/tasks/traiter-abonnement-entreprise.ts). NULL = aucun rappel
  // encore envoyé, ou remis à zéro après un paiement confirmé (nouveau cycle).
  dernierRappelAbonnementEnvoye: text("dernier_rappel_abonnement_envoye"),
  // D'où vient cette entreprise (2026-10-31) : lu à l'inscription depuis le cookie posé par un lien de campagne
  // (?utm_source=…&utm_medium=…&utm_campaign=…, ou ?ref=CODE pour un parrainage) — voir src/lib/acquisition/origine.ts.
  // Donnée de suivi commercial uniquement, jamais utilisée pour un droit d'accès ; nettoyée (a-z0-9_.- , 60 caractères).
  origineSource: text("origine_source"),
  origineSupport: text("origine_support"),
  origineCampagne: text("origine_campagne"),
  origineParrain: text("origine_parrain"),
  creeLe: timestamp("cree_le").notNull().defaultNow(),
  // Palier 1 — mentions légales obligatoires avant le premier devis (voir
  // docs/palier-1-*, section 2). niu/rccm/adresse restent nullable ici :
  // c'est le contrôle applicatif (bloquer la création d'un devis) qui rend
  // le NIU obligatoire en pratique, pas une contrainte NOT NULL — une
  // entreprise doit pouvoir exister (inscription, invitations...) avant
  // d'avoir renseigné ses informations fiscales.
  niu: text("niu"),
  rccm: text("rccm"),
  adresse: text("adresse"),
  ville: text("ville"),
  assujettiTVA: boolean("assujetti_tva").notNull().default(true),
  // Compteurs de numérotation séquentielle — incrémentés atomiquement par
  // une seule requête UPDATE ... RETURNING, jamais lus puis réécrits en deux
  // temps côté application (voir docs/palier-1-*, section 5, et
  // src/lib/facturation/numerotation.ts).
  compteurFactures: integer("compteur_factures").notNull().default(0),
  compteurDevis: integer("compteur_devis").notNull().default(0),
  // Cycle Achats (échange du 2026-09-07) — un Bon de commande fournisseur
  // n'est pas un document fiscal (pas de contrainte légale de séquence sans
  // trou), mais réutilise le même mécanisme atomique éprouvé que
  // Devis/Facture plutôt que d'en inventer un nouveau.
  compteurBonsCommandeAchat: integer("compteur_bons_commande_achat").notNull().default(0),
  // Extensions Ventes (échange du 2026-09-07) — Bon de commande client
  // (Sales Order), série distincte du Bon de commande fournisseur ci-dessus.
  compteurBonsCommandeVente: integer("compteur_bons_commande_vente").notNull().default(0),
  // Reçus de vente (échange du 2026-09-07) — série distincte, jamais mêlée à
  // la numérotation des Factures.
  compteurRecusVente: integer("compteur_recus_vente").notNull().default(0),
  // Factures d'acompte (échange du 2026-09-07) — série distincte, jamais
  // mêlée à la numérotation des Factures.
  compteurFacturesAcompte: integer("compteur_factures_acompte").notNull().default(0),
  // Avoirs clients partiels (2026-11-02) — série propre (AV-AAAA-NNNNNN), jamais mêlée à celle des factures.
  compteurAvoirsClient: integer("compteur_avoirs_client").notNull().default(0),
  // Journaux manuels (échange du 2026-09-07) — pas un document fiscal
  // (comme les Bons de commande), mais une référence stable utile pour
  // retrouver une écriture manuelle dans le Journal des écritures.
  compteurJournauxManuels: integer("compteur_journaux_manuels").notNull().default(0),
  // Réservations (Booking, échange du 2026-09-13) — pas un document fiscal,
  // mais une référence lisible pour retrouver un rendez-vous (RDV-2026-000123).
  compteurReservations: integer("compteur_reservations").notNull().default(0),
  // Démo publique (2026-09-28) — nombre de fois où "Voir la démo" (site vitrine) a été utilisé pour se
  // connecter automatiquement à CETTE entreprise (voir src/lib/actions/demo.ts). Reste à 0 pour toute
  // vraie entreprise cliente : seul le tenant démo identifié par EMAIL_DEMO (src/lib/demo.ts) l'incrémente.
  compteurUtilisationsDemo: integer("compteur_utilisations_demo").notNull().default(0),
  // Verrouillage de transactions (Zoho Books > Comptable, échange du
  // 2026-09-07) — aucune écriture comptable (Facture, Dépense, Paiement,
  // Journal manuel...) ne peut être datée à cette date ou avant, contrôle
  // centralisé dans creerEcritures() (src/lib/comptabilite/ecritures.ts),
  // jamais dupliqué dans chaque action appelante. NULL = aucun verrouillage.
  dateVerrouillageComptable: timestamp("date_verrouillage_comptable"),
  // Personnalisation (échange du 2026-09-13) — logo affiché dans la sidebar,
  // le portail client, les pages publiques (Booking/Recrutement) et les PDF
  // de devis/factures ; couleurMarque surcharge --primary (et les jetons
  // --sidebar-primary/--sidebar-ring/--ring, volontairement découplés de
  // --primary dans globals.css) à l'exécution. Tous nullable : sans
  // personnalisation, l'identité Vertex One par défaut s'applique.
  logoCleStockage: text("logo_cle_stockage"),
  logoTypeMime: text("logo_type_mime"),
  couleurMarque: text("couleur_marque"),
  // Logo en filigrane sur les PDF de vente (devis, factures…) : activé par défaut, désactivable dans Paramètres.
  filigraneDocuments: boolean("filigrane_documents").notNull().default(true),
  // Paiement en plusieurs fois (2026-10-25) : le client choisit le montant de chaque tranche, jusqu'au solde de sa facture. Activé par défaut.
  paiementEnTranches: boolean("paiement_en_tranches").notNull().default(true),
  // Le client peut demander la révision d'un devis (arguments + contre-proposition) depuis son lien : activé par défaut, l'entreprise peut le désactiver.
  revisionDevisActive: boolean("revision_devis_active").notNull().default(true),
  // Relance automatique des prospects qualifiés (2026-11-19) : DÉSACTIVÉE par défaut (elle envoie des e-mails aux prospects sans clic). Délais en jours
  // après la qualification (« 3,7,14 » = un e-mail à J+3, J+7 puis J+14 — l'écart se compte depuis le précédent envoi) et plafond d'e-mails automatiques par jour.
  sequenceProspectsActive: boolean("sequence_prospects_active").notNull().default(false),
  sequenceProspectsDelais: text("sequence_prospects_delais").notNull().default("3,7,14"),
  sequenceProspectsPlafond: integer("sequence_prospects_plafond").notNull().default(30),
  // Séquence de bienvenue (2026-12-14) : e-mails envoyés aux NOUVEAUX leads (qui ont donné leur accord) aux jours indiqués (« 0,2,4,7,10 » = le jour même,
  // puis 2, 4, 7 et 10 jours après). Désactivée par défaut, plafonnée par jour, jamais activée par du code.
  sequenceBienvenueActive: boolean("sequence_bienvenue_active").notNull().default(false),
  sequenceBienvenueDelais: text("sequence_bienvenue_delais").notNull().default("0,2,4,7,10"),
  sequenceBienvenuePlafond: integer("sequence_bienvenue_plafond").notNull().default(30),
  // Premier mois de l'exercice comptable (priorité 4.6) : 1 = année civile. Modifiable tant qu'aucun exercice n'est clôturé.
  moisDebutExercice: integer("mois_debut_exercice").notNull().default(1),
  // Réglage de l'Administrateur : les Managers voient les données de toute l'entreprise (modules métier seulement, voir
  // MODULES_OUVERTS_AUX_MANAGERS dans src/lib/permissions.ts) au lieu de leur seule équipe. Désactivé par défaut.
  managersVoientTout: boolean("managers_voient_tout").notNull().default(false),
  // Partage du recrutement dans un groupe (2026-10-26) : exception VOLONTAIRE à l'isolation entre filiales. Deux entreprises du même groupe
  // ne se voient (postes et candidatures) que si les DEUX ont activé ce réglage. La RLS reste strictement par entreprise : le partage passe
  // par src/lib/recrutement/partage.ts, qui rouvre une transaction DANS l'entreprise propriétaire après avoir vérifié le groupe et les deux réglages.
  recrutementPartageGroupe: boolean("recrutement_partage_groupe").notNull().default(false),
  // Fiche de présence journalière (2026-10-27) : le gérant de la fiche (un Manager ou l'Administrateur ; l'Administrateur peut le changer à tout
  // moment) fait l'appel chaque jour pour toute l'entreprise. Sans clé étrangère : l'identifiant est revérifié (même entreprise, actif, Administrateur
  // ou Manager) à chaque usage.
  gerantPresencesId: text("gerant_presences_id"),
  // Même principe que le recrutement : deux entreprises du même groupe ne joignent leurs employés sur une fiche que si LES DEUX ont activé ce réglage.
  presencesPartageesGroupe: boolean("presences_partagees_groupe").notNull().default(false),
  // Partage des fiches collaborateur dans un groupe (2026-11-04) : même principe (les DEUX entreprises doivent l'activer). Ne partage qu'une liste blanche de
  // champs en lecture seule (nom, photo, poste, rôle, contrat, arrivée, département, téléphone, naissance) — JAMAIS le salaire ni le reste de la fiche.
  fichesPartageesGroupe: boolean("fiches_partagees_groupe").notNull().default(false),
  // Fiches OUVERTES à des entreprises du groupe (2026-11-11) : identifiants des entreprises partenaires que l'Administrateur a autorisées à consulter ET
  // modifier les infos de ses fiches (collaborateurs et stagiaires), jamais le salaire ni le reste de la rémunération. Un sens à la fois : A ouvre à B
  // n'ouvre pas B à A. N'a d'effet que si les deux entreprises sont (encore) dans le même groupe. Voir src/lib/rh/fiches-ouvertes.ts.
  fichesOuvertesA: json("fiches_ouvertes_a").$type<string[]>().notNull().default([]),
  // Souhait d'anniversaire (2026-11-04) : si vrai, la tâche quotidienne envoie aussi un email « Joyeux anniversaire » à la personne concernée (désactivé par défaut).
  souhaitAnniversaireEmail: boolean("souhait_anniversaire_email").notNull().default(false),
  // Les tables des paliers suivants (Projets, Documents, RH...) portent
  // toutes une colonne entrepriseId — jamais de table sans cette clé (voir CLAUDE.md).
});

/**
 * Département/service (2026-09-15) — étiquette organisationnelle pure pour
 * regrouper des employés (affichage RH), jamais une frontière de visibilité :
 * volontairement non branché dans portee()/idsVisibles() (src/lib/portee.ts)
 * — décision de sécurité/produit distincte, non prise ici. Même gabarit que
 * categorieTicketSupport (RLS standard + FORCE ROW LEVEL SECURITY).
 */
export const service = pgTable(
  "service",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("service_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const utilisateur = pgTable(
  "utilisateur",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    email: text("email").notNull(),
    // Pas de motDePasseHash ici : Better-Auth stocke le mot de passe (haché
    // scrypt, son algorithme par défaut) dans sa propre table "account"
    // (providerId "credential"), liée à cet utilisateur — jamais sur cette table.
    nomComplet: text("nom_complet").notNull(),
    // emailVerifie/image/misAJourLe : champs "core" requis par le modèle
    // User de Better-Auth (voir @better-auth/core/dist/db/schema/user.d.mts),
    // mappés depuis auth.ts (user.fields) sur ces colonnes françaises.
    emailVerifie: boolean("email_verifie").notNull().default(false),
    image: text("image"),
    // Photo de la fiche collaborateur (2026-11-04) : clé R2, jamais servie par son seul lien (route /app/rh/photo/...).
    photoCleStockage: text("photo_cle_stockage"),
    photoTypeMime: text("photo_type_mime"),
    role: roleSysteme("role").notNull().default("EMPLOYE"),
    statut: statutUtilisateur("statut").notNull().default("ACTIF"),
    managerId: text("manager_id"), // auto-référence vers utilisateur.id — portée "EQUIPE"
    // Département (2026-09-15) — étiquette organisationnelle, jamais utilisée
    // pour la visibilité des données (voir le commentaire sur la table `service`).
    serviceId: text("service_id").references(() => service.id),
    // Préférences personnelles (échange du 2026-09-13) — jamais imposées aux
    // collègues, contrairement au logo/couleur d'entreprise (voir
    // entreprise.couleurMarque). additionalFields sur src/lib/auth.ts, sans
    // input:false (contrairement à role/statut/entrepriseId) : l'utilisateur
    // doit pouvoir les changer lui-même via authClient.updateUser().
    langue: text("langue").notNull().default("fr"), // "fr" | "en"
    theme: text("theme").notNull().default("systeme"), // "clair" | "sombre" | "systeme"
    // Ordre personnel des modules de la sidebar (Tranche 3) — null = ordre
    // par défaut (celui codé dans MODULES_MENU), jamais rien de plus.
    ordreModules: json("ordre_modules").$type<string[]>(),
    // Modules auxquels l'Administrateur donne accès à ce collaborateur (2026-09-20).
    // null = tous ceux de son rôle. Ne fait que restreindre la matrice du rôle,
    // jamais l'élargir — voir peut() dans src/lib/permissions.ts.
    modulesAutorises: json("modules_autorises").$type<string[]>(),
    // Présence en ligne (2026-09-20) : dernière fois où son navigateur a interrogé la messagerie. « En ligne » = moins
    // de 2 minutes. Jamais exposé via Better-Auth.
    derniereActiviteLe: timestamp("derniere_activite_le"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    misAJourLe: timestamp("mis_a_jour_le").notNull().defaultNow(),
  },
  (table) => [
    // Unicité GLOBALE sur l'email (pas seulement par entreprise) — bug réel
    // découvert le 2026-09-14 : Better-Auth authentifie par email seul, sans
    // connaître l'entrepriseId au moment de la connexion (voir CLAUDE.md,
    // "le cas particulier des tables d'authentification"). Avec l'ancienne
    // contrainte composite (entrepriseId, email), la même adresse pouvait
    // s'inscrire dans plusieurs entreprises différentes — Better-Auth ne
    // sait alors plus quel compte authentifier et échoue avec "Invalid
    // email or password" même avec le bon mot de passe. Confirmé en
    // conditions réelles (double inscription accidentelle avec le même
    // email → connexion cassée) avant d'être corrigé ici.
    uniqueIndex("utilisateur_email_unique").on(table.email),
    index("utilisateur_entreprise_idx").on(table.entrepriseId),
    // Portée "EQUIPE" (src/lib/portee.ts) interroge cette colonne à chaque
    // itération d'un parcours multi-niveaux (2026-09-15) — sans index, une
    // entreprise de 100+ employés ferait un scan complet à chaque niveau.
    index("utilisateur_manager_idx").on(table.managerId),
    // Permissive et non stricte : Better-Auth lit/écrit cette table avant
    // qu'une session (donc un app.entreprise_id) n'existe — voir CLAUDE.md,
    // "Le cas particulier des tables d'authentification". La RLS stricte
    // protège les tables métier (invitation, domaineEmail, dossierRH...),
    // pas celle-ci.
    pgPolicy("permissif_better_auth", { for: "all", using: sql`true`, withCheck: sql`true` }),
  ]
).enableRLS();

/**
 * Autorisation exceptionnelle, accordée par l'Administrateur, pour qu'un
 * Manager voie aussi les données RH d'un département qui n'est pas le sien
 * (2026-09-15). N'entre jamais en jeu pour la hiérarchie de management
 * (toujours visible, quel que soit le département — voir idsVisibles(),
 * src/lib/portee.ts) : uniquement pour étendre la visibilité RH au-delà de
 * son propre département, jamais pour la restreindre.
 */
export const autorisationDepartementRh = pgTable(
  "autorisation_departement_rh",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    utilisateurId: text("utilisateur_id")
      .notNull()
      .references(() => utilisateur.id),
    serviceId: text("service_id")
      .notNull()
      .references(() => service.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("autorisation_departement_rh_entreprise_idx").on(table.entrepriseId),
    uniqueIndex("autorisation_departement_rh_unique").on(table.utilisateurId, table.serviceId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const invitation = pgTable(
  "invitation",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    email: text("email").notNull(),
    roleProposee: roleSysteme("role_proposee").notNull(),
    // Renseignés seulement pour un rôle interne (pas CLIENT) — repris tels quels pour
    // créer automatiquement la fiche employé à l'activation du compte (Palier 5).
    postePropose: text("poste_propose"),
    typeContratPropose: text("type_contrat_propose"), // "CDI" | "CDD" | "STAGE" | "PRESTATAIRE"
    dateEmbauchePropose: timestamp("date_embauche_propose"), // saisie humaine, jamais déduite
    // Date de naissance saisie par qui invite (AAAA-MM-JJ) : copiée sur la fiche RH à l'activation (fiche collaborateur, 2026-11-04).
    dateNaissancePropose: text("date_naissance_propose"),
    // Fin du contrat (stage ou CDD) — copiée vers dossier_rh.date_fin_contrat à l'activation ; indispensable à un stagiaire professionnel (fin de stage).
    dateFinPropose: timestamp("date_fin_propose"),
    // Manager proposé (2026-09-15) — copié vers utilisateur.managerId à
    // l'activation (accepterInvitation()), même patron que postePropose.
    // Pas de .references() : mirror volontaire de utilisateur.managerId,
    // qui n'en a pas non plus (auto-référence jamais contrainte en dur).
    managerPropose: text("manager_propose"),
    // Modules choisis par l'Administrateur à l'invitation — copiés vers
    // utilisateur.modulesAutorises à l'activation. null = tous ceux du rôle.
    modulesPropose: json("modules_propose").$type<string[]>(),
    // Assistance client (échange du 2026-09-13) — renseigné seulement quand
    // roleProposee = "CLIENT" et qu'on invite un Contact CRM précis au
    // portail (jamais pour un collaborateur interne). Référence tardive
    // (AnyPgColumn) : contact est déclarée plus bas dans ce fichier.
    contactId: text("contact_id").references((): AnyPgColumn => contact.id),
    jeton: text("jeton").notNull().unique(),
    expireLe: timestamp("expire_le").notNull(),
    utiliseeLe: timestamp("utilisee_le"),
  },
  (table) => [
    index("invitation_entreprise_idx").on(table.entrepriseId),
    // Lecture : permissive quand aucune session n'est active (recherche
    // anonyme par jeton dans accepterInvitation) ; sinon strictement limitée
    // à l'entreprise de la session — jamais les deux à la fois.
    pgPolicy("isolation_entreprise_lecture", {
      for: "select",
      // nullif(..., '') IS NULL plutôt que IS NULL seul : sur une connexion
      // Neon fraîche (via le pooler), current_setting(..., true) renvoie une
      // chaîne vide, pas SQL NULL — confirmé par test réel (le lien
      // d'invitation était introuvable en anonyme malgré une policy qui
      // semblait correcte sur le papier). Voir CLAUDE.md.
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true) OR nullif(current_setting('app.entreprise_id', true), '') IS NULL`,
    }),
    // Écriture : toujours stricte, y compris pour la mise à jour qui marque
    // une invitation "utilisée" — cette opération s'exécute dans
    // avecEntreprise(invitation.entrepriseId, ...), jamais anonymement.
    pgPolicy("isolation_entreprise_ecriture", {
      for: "insert",
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("isolation_entreprise_modification", {
      for: "update",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("isolation_entreprise_suppression", {
      for: "delete",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Clés d'API d'une entreprise (2026-10-09) — permettent à un site externe de l'entreprise (ex. Global Mobility) de lui
// créer des leads, sans compte ni session. La clé en clair n'est JAMAIS conservée : seule son empreinte SHA-256 l'est,
// et la clé n'est montrée qu'une fois, à sa création. Révocable à tout moment. Lecture anonyme par empreinte (le point
// d'entrée n'a pas de session et doit retrouver l'entreprise à partir de la clé seule), même modèle que `invitation`
// (jeton) : lecture permissive uniquement quand `app.entreprise_id` n'est pas positionné, jamais en écriture.
export const cleApiEntreprise = pgTable(
  "cle_api_entreprise",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(), // libellé donné par l'Administrateur, ex. « Site Global Mobility »
    prefixe: text("prefixe").notNull(), // premiers caractères, pour reconnaître la clé dans la liste sans la révéler
    empreinte: text("empreinte").notNull().unique(), // SHA-256 hexadécimal de la clé
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    dernierUsageLe: timestamp("dernier_usage_le"),
    revoqueeLe: timestamp("revoquee_le"),
    // Peut créer des factures payées (POST /api/externe/factures) : refusé par défaut, accordé explicitement par l'Administrateur.
    autoriseFacturation: boolean("autorise_facturation").notNull().default(false),
    // Boutique en ligne connectée (2026-11-12) : la clé peut lire le stock et lui déclarer les commandes du site (GET /api/externe/stock,
    // POST /api/externe/stock/commandes). Refusé par défaut. Le dépôt choisi est celui dont le site voit le stock et d'où ses commandes
    // sortent ; nul = le dépôt principal.
    autoriseStock: boolean("autorise_stock").notNull().default(false),
    depotStockId: text("depot_stock_id").references(() => depot.id, { onDelete: "set null" }),
    // À qui vont les prospects reçus avec cette clé (2026-11-06). null = le premier administrateur actif. Voir src/lib/api-externe/assignation.ts.
    assignation: json("assignation").$type<RegleAssignation>(),
  },
  (table) => [
    index("cle_api_entreprise_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise_lecture", {
      for: "select",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true) OR nullif(current_setting('app.entreprise_id', true), '') IS NULL`,
    }),
    pgPolicy("isolation_entreprise_ecriture", {
      for: "insert",
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("isolation_entreprise_modification", {
      for: "update",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("isolation_entreprise_suppression", {
      for: "delete",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Pages Facebook reliées à une entreprise (2026-10-13) : les prospects des publicités à formulaire arrivent comme leads.
// DEUX tables, pour ne jamais ouvrir en lecture anonyme celle qui porte le jeton : `connexion_facebook` (stricte, jeton
// d'accès de la page CHIFFRÉ) et `routage_facebook_page` (carve-out : seulement « quelle entreprise possède cette page »,
// lue sans session par le webhook de Meta, comme `invitation` ou `cle_api_entreprise`). Une page ne peut être reliée qu'à
// UNE entreprise (index unique sur page_id).
export const connexionFacebook = pgTable(
  "connexion_facebook",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    pageId: text("page_id").notNull(),
    pageNom: text("page_nom").notNull(),
    jetonChiffre: text("jeton_chiffre").notNull(), // AES-256-GCM (src/lib/facebook/jetons.ts), jamais en clair ni renvoyé au navigateur
    connecteParId: text("connecte_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    dernierLeadLe: timestamp("dernier_lead_le"),
    // À qui vont les prospects de cette page (2026-11-06). null = le premier administrateur actif.
    assignation: json("assignation").$type<RegleAssignation>(),
  },
  (table) => [
    uniqueIndex("connexion_facebook_page_unique").on(table.pageId),
    index("connexion_facebook_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise_lecture", { for: "select", using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)` }),
    pgPolicy("isolation_entreprise_ecriture", { for: "insert", withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)` }),
    pgPolicy("isolation_entreprise_modification", {
      for: "update",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("isolation_entreprise_suppression", { for: "delete", using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)` }),
  ]
).enableRLS();

export const routageFacebookPage = pgTable(
  "routage_facebook_page",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    pageId: text("page_id").notNull(),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("routage_facebook_page_unique").on(table.pageId),
    index("routage_facebook_page_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise_lecture", {
      for: "select",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true) OR nullif(current_setting('app.entreprise_id', true), '') IS NULL`,
    }),
    pgPolicy("isolation_entreprise_ecriture", { for: "insert", withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)` }),
    pgPolicy("isolation_entreprise_modification", {
      for: "update",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("isolation_entreprise_suppression", { for: "delete", using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)` }),
  ]
).enableRLS();

// Journal des exports de données (2026-10-09) : qui a téléchargé quoi, quand, et combien de lignes. Un export complet
// des clients d'une entreprise est une opération sensible : elle laisse toujours une trace, jamais le contenu exporté.
export const journalExportDonnees = pgTable(
  "journal_export_donnees",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    utilisateurId: text("utilisateur_id")
      .notNull()
      .references(() => utilisateur.id),
    type: text("type").notNull(), // CONTACTS | LEADS | DEALS | PRODUITS | DEVIS | FACTURES | CHAMPS_CONTACT | MODELES_EMAIL
    nombreLignes: integer("nombre_lignes").notNull(),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("journal_export_donnees_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Documents rédigés dans Vertex One (2026-10-22) : lettres, contrats, comptes rendus... écrits dans l'éditeur (Documents →
// « Rédiger un document »), avec en-tête, pied de page et numéros de page, exportables en PDF et en Word. `contenu` est le
// document de l'éditeur (JSON, jamais du HTML : voir src/lib/redaction/contenu.ts qui le valide en liste blanche) ;
// `miseEnPage` règle l'en-tête, le pied de page et la numérotation (src/lib/redaction/mise-en-page.ts). Portée sur
// `assigneAId` (module DOCUMENTS), colonne propre à cette table comme partout ailleurs.
export const documentRedige = pgTable(
  "document_redige",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    titre: text("titre").notNull(),
    contenu: json("contenu").notNull().$type<unknown>(),
    miseEnPage: json("mise_en_page").notNull().$type<unknown>(),
    assigneAId: text("assigne_a_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    modifieLe: timestamp("modifie_le").notNull().defaultNow(),
  },
  (table) => [
    index("document_redige_entreprise_idx").on(table.entrepriseId),
    index("document_redige_assigne_idx").on(table.assigneAId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Souche des emails envoyés (2026-10-22) : copie de chaque email envoyé à un client — destinataire, objet, corps tel
// qu'il est parti, noms des pièces jointes — pour pouvoir toujours montrer ce qui a été écrit, à qui et quand. Les
// pièces jointes elles-mêmes ne sont pas conservées (le PDF d'un devis ou d'une facture se régénère depuis le document).
// Remplie par journaliserEmailEnvoye() (src/lib/crm/journaliser-email.ts), jamais depuis le navigateur.
export const emailEnvoye = pgTable(
  "email_envoye",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    // Null pour un envoi sans contact précis ; auteur nul pour un envoi automatique (relance, confirmation).
    contactId: text("contact_id").references((): AnyPgColumn => contact.id),
    auteurId: text("auteur_id").references(() => utilisateur.id),
    destinataire: text("destinataire").notNull(),
    sujet: text("sujet").notNull(),
    corpsHtml: text("corps_html").notNull(),
    piecesJointes: json("pieces_jointes").notNull().$type<{ nom: string; taille: number }[]>().default([]),
    // Suivi des ouvertures et des clics (2026-12-14) : la campagne d'origine et l'identifiant de l'e-mail chez Resend (relié aux événements reçus).
    campagneId: text("campagne_id"),
    resendId: text("resend_id"),
    // « DEVIS », « FACTURE », « RELANCE », « CAMPAGNE », « DOCUMENT », « EMAIL »… (libellé libre côté code).
    type: text("type").notNull().default("EMAIL"),
    envoyeLe: timestamp("envoye_le").notNull().defaultNow(),
  },
  (table) => [
    index("email_envoye_entreprise_idx").on(table.entrepriseId, table.envoyeLe),
    index("email_envoye_contact_idx").on(table.contactId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Tables internes Better-Auth (session, compte, vérification) — champs
// gardés aux noms natifs Better-Auth (anglais) pour éviter tout mapping
// "fields" superflu (source d'erreurs, voir CLAUDE.md) ; seule la table
// "user" est unifiée avec notre modèle métier "utilisateur" ci-dessus.
// Schéma de référence : @better-auth/core/dist/db/schema/{session,account,verification}.d.mts
export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    userId: text("user_id")
      .notNull()
      .references(() => utilisateur.id),
    expiresAt: timestamp("expires_at").notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
  },
  (table) => [
    index("session_user_idx").on(table.userId),
    pgPolicy("permissif_better_auth", { for: "all", using: sql`true`, withCheck: sql`true` }),
  ]
).enableRLS();

export const compte = pgTable(
  "account",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    providerId: text("provider_id").notNull(),
    issuer: text("issuer").notNull(),
    accountId: text("account_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => utilisateur.id),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"), // haché scrypt par Better-Auth — jamais sur "utilisateur"
  },
  (table) => [
    index("account_user_idx").on(table.userId),
    pgPolicy("permissif_better_auth", { for: "all", using: sql`true`, withCheck: sql`true` }),
  ]
).enableRLS();

export const verification = pgTable("verification", {
  id: text("id").primaryKey().$defaultFn(() => createId()),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
});

// Stub minimal — le module RH complet (congés, présence, salaire...) est le
// Palier 5, pas encore construit. Cette table existe déjà car le Palier 0
// (section 8) exige la création automatique d'une fiche employé pour tout
// rôle interne dès l'activation du compte, avec la date d'embauche réelle
// saisie à l'invitation — jamais une date système. Champs volontairement
// limités à ce que la section 8 utilise ; le reste viendra avec le Palier 5.
export const dossierRH = pgTable(
  "dossier_rh",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    utilisateurId: text("utilisateur_id")
      .notNull()
      .unique()
      .references(() => utilisateur.id),
    poste: text("poste").notNull(),
    // Fiche collaborateur (2026-11-04) : informations personnelles. Date de naissance AAAA-MM-JJ (rappel des anniversaires).
    dateNaissance: text("date_naissance"),
    telephone: text("telephone"),
    adresse: text("adresse"),
    urgenceNom: text("urgence_nom"),
    urgenceTelephone: text("urgence_telephone"),
    typeContrat: text("type_contrat").notNull(), // "CDI" | "CDD" | "STAGE" | "PRESTATAIRE"
    dateEmbauche: timestamp("date_embauche").notNull(),
    // Palier 5 — voir docs/palier-5-ressources-humaines-specification-technique.md.
    dateFinContrat: timestamp("date_fin_contrat"), // pour un CDD
    // Jamais rempli automatiquement (CLAUDE.md, règles métier) — saisi par un
    // Administrateur au moment qui lui convient. FCFA entier, comme toute
    // somme d'argent de ce projet (pas de Decimal, voir CLAUDE.md).
    salaireBase: integer("salaire_base"),
    nombrePersonnesACharge: integer("nombre_personnes_a_charge").notNull().default(0),
    soldeConges: numeric("solde_conges", { precision: 5, scale: 1, mode: "number" }).notNull().default(0),
    // Politique de congé assignée (échange du 2026-09-08, comparaison avec
    // Zoho People) — nullable : sans politique, l'Administrateur gère le
    // solde entièrement à la main comme avant cette tranche (rétrocompatible).
    // onDelete "set null" : supprimer une politique ne doit jamais bloquer
    // sur des employés qui y sont encore rattachés.
    politiqueCongeId: text("politique_conge_id").references((): AnyPgColumn => politiqueConge.id, { onDelete: "set null" }),
    // Offboarding (échange du 2026-09-08, comparaison avec Zoho People) —
    // renseigné uniquement à la clôture d'une demande de départ
    // (clotureDepart(), src/lib/actions/depart.ts), jamais avant. Dénormalisé
    // ici pour un affichage direct sans jointure vers demandeDepart.
    dateDepart: timestamp("date_depart"),
    // Shift assigné (échange du 2026-09-12, comparaison avec Zoho People) —
    // nullable, même rétrocompatibilité que politiqueCongeId : sans shift,
    // le pointage reste marqué PRESENT comme avant cette tranche.
    shiftId: text("shift_id").references((): AnyPgColumn => shift.id, { onDelete: "set null" }),
    // Stagiaire PROFESSIONNEL (2026-10-27) : un employé de contrat « STAGE » qui occupe déjà un poste, en période probatoire, rémunéré
    // (`salaireBase`, jamais rempli automatiquement). La date de fin de stage est `dateFinContrat`. À la fin, l'Administrateur DÉCIDE :
    // embauché (le contrat devient CDI/CDD, le compte est conservé) ou non retenu (le compte est désactivé). Renseignés seulement à la décision.
    decisionStage: text("decision_stage"), // null | "EMBAUCHE" | "NON_RETENU"
    dateDecisionStage: timestamp("date_decision_stage"),
    motifDecisionStage: text("motif_decision_stage"),
  },
  (table) => [
    index("dossier_rh_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Fiche d'un stagiaire ACADÉMIQUE (2026-10-27) : un étudiant en stage de formation, sans compte Vertex One (à la différence du stagiaire professionnel,
 * qui est un employé en période probatoire — voir `dossierRH.decisionStage`). L'indemnité mensuelle est une donnée de rémunération : visible de
 * l'Administrateur seul, jamais remplie automatiquement. À la fin : terminé, interrompu, ou embauché (une invitation est alors créée, `invitationId`).
 */
export const stagiaireAcademique = pgTable(
  "stagiaire_academique",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(),
    dateNaissance: text("date_naissance"), // AAAA-MM-JJ (rappel des anniversaires)
    photoCleStockage: text("photo_cle_stockage"),
    photoTypeMime: text("photo_type_mime"),
    telephone: text("telephone"),
    email: text("email"),
    etablissement: text("etablissement").notNull(),
    filiere: text("filiere"),
    niveau: text("niveau"),
    tuteurEcoleNom: text("tuteur_ecole_nom"),
    tuteurEcoleContact: text("tuteur_ecole_contact"),
    conventionReference: text("convention_reference"),
    mission: text("mission"),
    serviceId: text("service_id").references(() => service.id, { onDelete: "set null" }),
    // Le maître de stage (un employé de l'entreprise) : c'est aussi ce qui détermine qui voit la fiche parmi les Managers (portée « équipe »).
    maitreStageId: text("maitre_stage_id").references(() => utilisateur.id),
    dateDebut: timestamp("date_debut").notNull(),
    dateFin: timestamp("date_fin").notNull(),
    indemniteMensuelle: integer("indemnite_mensuelle"), // FCFA ; Administrateur seul
    evaluation: text("evaluation"),
    statut: text("statut").notNull().default("EN_COURS"), // "EN_COURS" | "TERMINE" | "INTERROMPU" | "EMBAUCHE"
    decisionLe: timestamp("decision_le"),
    motifDecision: text("motif_decision"),
    invitationId: text("invitation_id").references(() => invitation.id),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("stagiaire_academique_entreprise_idx").on(table.entrepriseId),
    index("stagiaire_academique_maitre_idx").on(table.maitreStageId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Boîte mail professionnelle provisionnée pour l'entreprise cliente — voir
// docs/palier-0-roles-permissions-specification-technique.md, section 8bis.
export const domaineEmail = pgTable(
  "domaine_email",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    domaine: text("domaine").notNull().unique(), // "nomentreprise.vertexone.app" ou "sonentreprise.com"
    statut: statutDomaineEmail("statut").notNull().default("SOUS_DOMAINE_VERTEX"),
    enregistrementsDns: json("enregistrements_dns"), // MX/SPF/DKIM/DMARC renvoyés par Migadu
    verifieLe: timestamp("verifie_le"),
  },
  (table) => [
    index("domaine_email_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// ---------------------------------------------------------------------------
// Palier 1 — CRM, Devis & Facturation. Voir docs/palier-1-*.
//
// Écart volontaire par rapport au schéma Prisma illustratif du document :
// ligne_devis, ligne_facture, paiement et avoir_facture portent aussi
// entrepriseId, alors que le document ne le montre que sur les tables
// "parentes" (Prospect, Devis, Facture). Sans cette colonne, leur policy RLS
// devrait faire un sous-select vers la table parente pour vérifier le
// tenant — plus lent, plus fragile. Une colonne dupliquée + comparaison
// directe reste la version la plus simple à auditer, et respecte la règle
// CLAUDE.md "toute nouvelle table porte un entrepriseId, sans exception".
//
// Montants stockés en entier (francs CFA) plutôt qu'en numeric flottant : le
// FCFA n'a pas de subdivision décimale utilisée en pratique, donc pas de
// centimes à représenter — évite tout risque d'arrondi sur l'argent lui-même.
// quantite et tauxTVA restent numeric (quantités fractionnaires possibles,
// taux à deux décimales).

// Reconstruction Leads/Contacts/Comptes/Deals sur le modèle de Zoho CRM
// (échange du 2026-09-06), en remplacement complet de l'ancien Prospect
// unique — aucune vraie donnée cliente n'existait encore, migration directe
// plutôt que double système transitoire. Quatre entités reliées :
//   Lead        — prospect non qualifié, avant tout travail commercial réel.
//   Contact     — la personne, ancrage permanent (ce que Dossier référence),
//                 créée à la conversion d'un Lead.
//   Compte      — la société optionnelle (cas B2B) qui regroupe des Contacts.
//   Deal        — l'opportunité commerciale avec un montant et une étape de
//                 pipeline ; c'est elle que Devis/Facture référencent, pas
//                 directement le Contact (un Contact peut avoir plusieurs
//                 Deals au fil du temps, exactement comme chez Zoho).
export const statutLead = pgEnum("statut_lead", ["NOUVEAU", "CONTACTE", "QUALIFIE", "DISQUALIFIE"]);
export const statutDeal = pgEnum("statut_deal", ["QUALIFICATION", "PROPOSITION", "NEGOCIATION", "GAGNE", "PERDU"]);

export const lead = pgTable(
  "lead",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(),
    societeCliente: text("societe_cliente"),
    telephone: text("telephone").notNull(), // numéro WhatsApp en priorité
    email: text("email"),
    statut: statutLead("statut").notNull().default("NOUVEAU"),
    notes: text("notes"),
    assigneAId: text("assigne_a_id")
      .notNull()
      .references(() => utilisateur.id),
    // Renseignés à la conversion (convertirLead()) — jamais modifiés après,
    // trace de ce que ce Lead est devenu plutôt qu'une ligne supprimée.
    convertiLe: timestamp("converti_le"),
    contactConvertiId: text("contact_converti_id"),
    dealConvertiId: text("deal_converti_id"),
    // Lead reçu d'un site externe via l'API (2026-10-09, cle_api_entreprise) : `sourceExterne` dit d'où il vient
    // (ex. « Site Global Mobility »), `referenceExterne` est l'identifiant de la demande chez l'émetteur — il sert à
    // ne jamais créer deux fois le même lead si l'émetteur renvoie sa requête.
    sourceExterne: text("source_externe"),
    referenceExterne: text("reference_externe"),
    // Espace où ce prospect suit sa procédure (page de suivi du site de l'entreprise), transmis par l'API des leads et repris
    // sur le contact à la conversion — voir src/lib/client-documents/espace-client.ts.
    espaceClientUrl: text("espace_client_url"),
    // Prospects qualifiés (2026-11-19) : un lead QUALIFIE non converti vit dans « Prospects qualifiés » (jamais dans les Contacts tant qu'il n'est pas
    // client). `qualifieLe` = le jour où il l'est devenu (tenu par changerStatutLead) ; `rappelLe` = le jour où l'équipe veut le relancer (AAAA-MM-JJ).
    qualifieLe: timestamp("qualifie_le"),
    rappelLe: date("rappel_le"),
    // Relance automatique : nombre d'e-mails automatiques déjà envoyés (0 = aucun), date du dernier, et — si la séquence est arrêtée (« a répondu »,
    // arrêt manuel) — quand et pourquoi. Remis à zéro quand le lead est (re)qualifié.
    sequenceEtape: integer("sequence_etape").notNull().default(0),
    sequenceDerniereLe: timestamp("sequence_derniere_le"),
    sequenceArreteeLe: timestamp("sequence_arretee_le"),
    sequenceArretMotif: text("sequence_arret_motif"), // "a_repondu" | "manuel"
    // Désinscription des messages marketing (2026-12-13) : posée par le lien de désinscription de l'e-mail ou à la main. Un prospect désinscrit ne
    // reçoit plus aucune relance automatique ni envoi groupé. Nul = a le droit d'être contacté.
    marketingDesinscritLe: timestamp("marketing_desinscrit_le"),
    // Accord de recevoir des messages marketing (2026-12-14) : posé à la création quand la personne a elle-même rempli un formulaire (One Form, page
    // d'atterrissage, API externe, publicité à formulaire), ou quand l'équipe coche « elle a accepté » ; nul = accord inconnu. La séquence de bienvenue
    // ne s'adresse qu'à ceux qui l'ont donné.
    consentementMarketingLe: timestamp("consentement_marketing_le"),
    // Séquence de bienvenue : même principe que la relance automatique des prospects qualifiés (étape, dernier envoi, arrêt et son motif).
    bienvenueEtape: integer("bienvenue_etape").notNull().default(0),
    bienvenueDerniereLe: timestamp("bienvenue_derniere_le"),
    bienvenueArreteeLe: timestamp("bienvenue_arretee_le"),
    bienvenueArretMotif: text("bienvenue_arret_motif"), // "a_repondu" | "qualifie" | "desinscrit" | "manuel"
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("lead_entreprise_idx").on(table.entrepriseId),
    index("lead_assigne_a_idx").on(table.assigneAId),
    uniqueIndex("lead_reference_externe_unique").on(table.entrepriseId, table.sourceExterne, table.referenceExterne).where(sql`${table.referenceExterne} IS NOT NULL`),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Historique des relances d'un prospect (2026-11-19) : chaque e-mail envoyé, conversation WhatsApp ouverte, appel ou note. Table à part de
// `interaction`, qui exige un Contact : un prospect n'en a pas encore (il n'en devient un qu'une fois client).
export const relanceProspect = pgTable(
  "relance_prospect",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    leadId: text("lead_id")
      .notNull()
      .references(() => lead.id),
    canal: text("canal").notNull(), // "email" | "whatsapp" | "appel" | "note"
    contenu: text("contenu").notNull(),
    auteurId: text("auteur_id").references(() => utilisateur.id),
    // Vrai pour un e-mail parti tout seul (relance automatique) : aucun utilisateur humain déclencheur (`auteurId` nul).
    automatique: boolean("automatique").notNull().default(false),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("relance_prospect_entreprise_idx").on(table.entrepriseId),
    index("relance_prospect_lead_idx").on(table.leadId, table.creeLe),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Nommée compteClient (pas "compte") pour éviter toute collision avec la
// table Better-Auth "compte" (identifiants de connexion, voir plus haut
// dans ce fichier) — deux concepts homonymes en français mais totalement
// distincts : celui-ci est le "Account" (société) au sens Zoho CRM.
export const compteClient = pgTable(
  "compte_client",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(),
    niu: text("niu"), // NIU de la société — nécessaire dès qu'on la facture (B2B)
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("compte_client_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const contact = pgTable(
  "contact",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    compteId: text("compte_id").references(() => compteClient.id), // nullable — un client particulier n'a pas de Compte
    nom: text("nom").notNull(),
    telephone: text("telephone").notNull(),
    email: text("email"),
    fonction: text("fonction"), // ex: "Directeur achats" — utile seulement si compteId est renseigné
    notes: text("notes"),
    assigneAId: text("assigne_a_id")
      .notNull()
      .references(() => utilisateur.id),
    // Portail client (échange du 2026-09-13) — lien 1:1 optionnel vers un
    // compte de connexion (role CLIENT, jamais interne). Nullable : la
    // grande majorité des Contacts n'ont jamais de compte portail.
    utilisateurId: text("utilisateur_id").unique().references(() => utilisateur.id),
    // Espace où ce client suit sa procédure (page de suivi du site de l'entreprise) : le client y est renvoyé à la fin de son
    // parcours (devis accepté, facture payée) — voir src/lib/client-documents/espace-client.ts.
    espaceClientUrl: text("espace_client_url"),
    // Liste de prix appliquée à ce client (2026-11-03, priorité 3.10) : propose ses prix à la création d'un devis, bon de commande, reçu…
    // Section analytique par défaut (priorité 4.5 suite) : les factures et reçus de ce client y sont rattachés à leur création.
    sectionAnalytiqueId: text("section_analytique_id").references((): AnyPgColumn => sectionAnalytique.id, { onDelete: "set null" }),
    listePrixId: text("liste_prix_id").references((): AnyPgColumn => listePrix.id, { onDelete: "set null" }),
    // Désinscription des messages marketing (2026-12-13) : un contact désinscrit est ignoré par les campagnes (e-mail et WhatsApp). Les documents
    // qu'on lui doit (devis, facture, relance de paiement) continuent de partir : ce ne sont pas des messages marketing.
    marketingDesinscritLe: timestamp("marketing_desinscrit_le"),
    // Accord de recevoir des messages marketing (2026-12-14) : repris du prospect à sa conversion, ou coché par l'équipe ; nul = accord inconnu.
    consentementMarketingLe: timestamp("consentement_marketing_le"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("contact_entreprise_idx").on(table.entrepriseId),
    index("contact_compte_idx").on(table.compteId),
    index("contact_assigne_a_idx").on(table.assigneAId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Champs personnalisés du Contact (2026-09-29) — chaque entreprise définit ses
// propres champs additionnels sur sa fiche Contact (ex. agence d'immigration :
// Destination, Passeport/CNI, Honoraires...), plutôt que de coder ces champs
// en dur dans `contact` : Vertex One reste un produit générique, un champ
// propre à un métier ne doit pas polluer la fiche Contact des autres
// entreprises clientes. Même patron EAV que `champFormulaire`/
// `valeurChampReponse` (One Form, plus haut dans ce fichier) — type distinct
// de `typeChampFormulaire` volontairement (pas de réutilisation) pour ne pas
// coupler deux fonctionnalités indépendantes. Le type d'un champ est immuable
// après création (voir src/lib/actions/champ-personnalise-contact.ts) — le
// changer casserait l'interprétation des valeurs déjà enregistrées.
export const typeChampContact = pgEnum("type_champ_contact", [
  "TEXTE_COURT",
  "TEXTE_LONG",
  "NOMBRE",
  "DATE",
  "EMAIL",
  "TELEPHONE",
  "CASE_A_COCHER",
  "LISTE_DEROULANTE",
]);

export const contactChampPersonnalise = pgTable(
  "contact_champ_personnalise",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    libelle: text("libelle").notNull(), // saisi par l'Administrateur, jamais traduit (donnée du tenant)
    type: typeChampContact("type").notNull(),
    obligatoire: boolean("obligatoire").notNull().default(false),
    options: json("options").$type<string[]>(), // uniquement pour LISTE_DEROULANTE
    ordre: integer("ordre").notNull().default(0),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("contact_champ_personnalise_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const contactChampValeur = pgTable(
  "contact_champ_valeur",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id),
    champId: text("champ_id")
      .notNull()
      .references(() => contactChampPersonnalise.id),
    valeur: text("valeur").notNull(), // un champ vide n'a simplement pas de ligne
  },
  (table) => [
    index("contact_champ_valeur_entreprise_idx").on(table.entrepriseId),
    index("contact_champ_valeur_contact_idx").on(table.contactId),
    uniqueIndex("contact_champ_valeur_contact_champ_unique").on(table.contactId, table.champId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const deal = pgTable(
  "deal",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    titre: text("titre").notNull(),
    montant: integer("montant").notNull().default(0), // FCFA entier, voir CLAUDE.md
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id),
    // Dénormalisé depuis contact.compteId — évite une jointure supplémentaire
    // pour afficher "Compte" dans chaque ligne de liste (comme Zoho affiche
    // Account Name directement sur la liste des Deals), tenu à jour à la
    // création uniquement : un Deal ne change pas de compte après coup.
    compteId: text("compte_id").references(() => compteClient.id),
    statut: statutDeal("statut").notNull().default("QUALIFICATION"),
    dateClotureEstimee: timestamp("date_cloture_estimee"),
    assigneAId: text("assigne_a_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("deal_entreprise_idx").on(table.entrepriseId),
    index("deal_contact_idx").on(table.contactId),
    index("deal_assigne_a_idx").on(table.assigneAId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Contacts supplémentaires d'un Deal (2026-09-29) — deal.contactId reste le contact principal, obligatoire,
// inchangé (tout le code existant qui en dépend continue de fonctionner sans modification : création,
// listes/Kanban, segments marketing, automatisations). Cette table ne fait qu'AJOUTER des contacts secondaires,
// pour le cas réel d'un dossier concernant plusieurs personnes (ex. un couple sur un même dossier d'immigration)
// — jamais un remplacement du contact principal. Même patron que membreCanal (One Chat) pour la relation
// many-to-many.
export const dealContact = pgTable(
  "deal_contact",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    dealId: text("deal_id")
      .notNull()
      .references(() => deal.id),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id),
  },
  (table) => [
    index("deal_contact_entreprise_idx").on(table.entrepriseId),
    index("deal_contact_deal_idx").on(table.dealId),
    uniqueIndex("deal_contact_deal_contact_unique").on(table.dealId, table.contactId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Timeline du pipeline (inspirée du timeline de Deal dans Zoho CRM) —
// remplace historiqueStatutProspect, maintenant attachée au Deal plutôt
// qu'au Contact : c'est le Deal qui porte une étape de pipeline.
export const historiqueStatutDeal = pgTable(
  "historique_statut_deal",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    dealId: text("deal_id")
      .notNull()
      .references(() => deal.id),
    ancienStatut: statutDeal("ancien_statut"), // NULL à la création du deal
    nouveauStatut: statutDeal("nouveau_statut").notNull(),
    modifieParId: text("modifie_par_id")
      .notNull()
      .references(() => utilisateur.id),
    modifieLe: timestamp("modifie_le").notNull().defaultNow(),
  },
  (table) => [
    index("historique_statut_deal_entreprise_idx").on(table.entrepriseId),
    index("historique_statut_deal_deal_idx").on(table.dealId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const statutTacheCrm = pgEnum("statut_tache_crm", ["NON_COMMENCEE", "EN_COURS", "TERMINEE", "DIFFEREE"]);
export const prioriteTacheCrm = pgEnum("priorite_tache_crm", ["BASSE", "NORMALE", "HAUTE"]);

// Activités CRM (inspirées de l'Accueil de Zoho CRM, échange du 2026-09-06)
// — distinctes de `tache` (Palier 2, rattachée à un Projet) : celles-ci se
// rattachent à un Lead, un Contact ou un Deal, jamais à un Projet. "Relatif
// à" (leadId/contactId/dealId) reste nullable et non exclusif entre eux à la
// base — même principe que dossierId/projetId sur `commentaire` — le
// contact et le deal/lead peuvent tous les deux être renseignés (le contact
// d'un deal précis, par exemple).
export const tacheCrm = pgTable(
  "tache_crm",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    objet: text("objet").notNull(),
    statut: statutTacheCrm("statut").notNull().default("NON_COMMENCEE"),
    priorite: prioriteTacheCrm("priorite").notNull().default("NORMALE"),
    dateEcheance: timestamp("date_echeance"),
    leadId: text("lead_id").references(() => lead.id),
    contactId: text("contact_id").references(() => contact.id),
    dealId: text("deal_id").references(() => deal.id),
    assigneAId: text("assigne_a_id")
      .notNull()
      .references(() => utilisateur.id),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    termineeLe: timestamp("terminee_le"),
  },
  (table) => [
    index("tache_crm_entreprise_idx").on(table.entrepriseId),
    index("tache_crm_assigne_idx").on(table.assigneAId),
    index("tache_crm_lead_idx").on(table.leadId),
    index("tache_crm_contact_idx").on(table.contactId),
    index("tache_crm_deal_idx").on(table.dealId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const reunionCrm = pgTable(
  "reunion_crm",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    titre: text("titre").notNull(),
    dateDebut: timestamp("date_debut").notNull(),
    dateFin: timestamp("date_fin").notNull(),
    leadId: text("lead_id").references(() => lead.id),
    contactId: text("contact_id").references(() => contact.id),
    dealId: text("deal_id").references(() => deal.id),
    assigneAId: text("assigne_a_id")
      .notNull()
      .references(() => utilisateur.id),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("reunion_crm_entreprise_idx").on(table.entrepriseId),
    index("reunion_crm_assigne_idx").on(table.assigneAId),
    index("reunion_crm_lead_idx").on(table.leadId),
    index("reunion_crm_contact_idx").on(table.contactId),
    index("reunion_crm_deal_idx").on(table.dealId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const interaction = pgTable(
  "interaction",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id),
    type: text("type").notNull(), // "appel" | "whatsapp" | "email" | "rendez-vous" | "note"
    contenu: text("contenu").notNull(),
    // Nullable (2026-09-29) : un email envoyé automatiquement (relance de facture, confirmation après acceptation
    // publique d'un devis) n'a pas d'utilisateur humain déclencheur — voir journaliserEmailEnvoye(), src/lib/crm/journaliser-email.ts.
    auteurId: text("auteur_id").references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("interaction_entreprise_idx").on(table.entrepriseId),
    index("interaction_contact_idx").on(table.contactId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const devis = pgTable(
  "devis",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    // Dépôt d'où sort (vente) ou où entre (achat) le stock de ce document ; nul = le dépôt principal (priorité 1.3, 2026-11-02).
    depotId: text("depot_id").references(() => depot.id),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    numero: text("numero").notNull(), // "DEV-2026-000042" — généré à l'émission, jamais avant
    // Découplage Books/CRM (échange du 2026-09-07) — dealId optionnel
    // (renseigné seulement quand ce document vient réellement du pipeline
    // CRM) ; contactId/assigneAId sont la seule source de vérité du client,
    // voir src/lib/facturation/client-document.ts.
    dealId: text("deal_id").references(() => deal.id),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id),
    // Dénormalisé depuis contact.compteId, jamais saisi — même patron que
    // deal.compteId.
    compteId: text("compte_id").references(() => compteClient.id),
    assigneAId: text("assigne_a_id")
      .notNull()
      .references(() => utilisateur.id),
    statut: statutDevis("statut").notNull().default("BROUILLON"),
    // Devis saisi dans une autre devise (2026-11-04) : devise, total TTC en centièmes de cette devise et taux figé à la création (FCFA pour une
    // unité, en millièmes). Les lignes et les totaux restent en FCFA ; la facture qui en découle reprend ces trois valeurs. Nuls = devis en FCFA.
    devise: text("devise"),
    montantDeviseCentimes: integer("montant_devise_centimes"),
    tauxChangeMilliemes: integer("taux_change_milliemes"),
    dateValidite: timestamp("date_validite").notNull(),
    // Réponse du client depuis son lien public (2026-09-20) : quand, pourquoi
    // (refus) et depuis quelle adresse IP — preuve, jamais transmise par le client.
    reponseLe: timestamp("reponse_le"),
    motifRefus: text("motif_refus"),
    reponseIP: text("reponse_ip"),
    montantHT: integer("montant_ht").notNull(),
    montantTVA: integer("montant_tva").notNull(),
    montantTTC: integer("montant_ttc").notNull(),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("devis_entreprise_numero_unique").on(table.entrepriseId, table.numero),
    index("devis_entreprise_idx").on(table.entrepriseId),
    index("devis_contact_idx").on(table.contactId),
    index("devis_assigne_a_idx").on(table.assigneAId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const ligneDevis = pgTable(
  "ligne_devis",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    devisId: text("devis_id")
      .notNull()
      .references(() => devis.id),
    // Nullable — une ligne de Devis peut rester en texte libre, comme
    // avant le catalogue Produits (échange du 2026-09-07). Voir produit.
    produitId: text("produit_id").references(() => produit.id),
    designation: text("designation").notNull(),
    quantite: numeric("quantite", { precision: 10, scale: 2, mode: "number" }).notNull(),
    prixUnitaire: integer("prix_unitaire").notNull(),
    tauxTVA: numeric("taux_tva", { precision: 5, scale: 2, mode: "number" }).notNull().default(19.25),
  },
  (table) => [
    index("ligne_devis_entreprise_idx").on(table.entrepriseId),
    index("ligne_devis_devis_idx").on(table.devisId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const facture = pgTable(
  "facture",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    // Dépôt d'où sort (vente) ou où entre (achat) le stock de ce document ; nul = le dépôt principal (priorité 1.3, 2026-11-02).
    depotId: text("depot_id").references(() => depot.id),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    numero: text("numero").notNull(), // "FAC-2026-000042" — séquentiel, sans trou (section 5)
    // Découplage Books/CRM (échange du 2026-09-07) — voir devis.dealId/
    // contactId ci-dessus pour le raisonnement complet.
    dealId: text("deal_id").references(() => deal.id),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id),
    compteId: text("compte_id").references(() => compteClient.id),
    assigneAId: text("assigne_a_id")
      .notNull()
      .references(() => utilisateur.id),
    devisOrigineId: text("devis_origine_id").references(() => devis.id),
    // Renseigné quand cette Facture a été générée automatiquement par le
    // worker de facturation récurrente plutôt que saisie/acceptée à la main
    // (échange du 2026-09-07, voir genererFacturesRecurrentesDues()) —
    // référence en avant vers une table définie plus bas dans ce fichier,
    // sûr avec drizzle-orm car .references() prend un callback évalué
    // paresseusement, jamais au chargement du module.
    factureRecurrenteId: text("facture_recurrente_id").references(() => factureRecurrente.id),
    statut: statutFacture("statut").notNull().default("EMISE"),
    montantHT: integer("montant_ht").notNull(),
    montantTVA: integer("montant_tva").notNull(),
    montantTTC: integer("montant_ttc").notNull(),
    dateEmission: timestamp("date_emission").notNull().defaultNow(),
    dateEcheance: timestamp("date_echeance").notNull(),
    // Réponse du client depuis son lien public (2026-09-20) : "ACCEPTEE" ou
    // "CONTESTEE". Indépendante du statut de règlement (EMISE/PAYEE/...) : une
    // facture n'est jamais supprimée, seulement contestée ou annulée par avoir.
    reponseClient: text("reponse_client"),
    reponseClientLe: timestamp("reponse_client_le"),
    motifContestation: text("motif_contestation"),
    // Facture émise pour un paiement fait dans une autre devise (site connecté, 2026-11-04) : code à trois lettres (EUR, USD, CAD, XOF),
    // montant en centièmes de cette devise et taux appliqué (FCFA pour une unité, en millièmes). Nuls = facture en FCFA. La comptabilité
    // et tous les totaux restent en FCFA : ces trois colonnes ne servent qu'à AFFICHER ce que le client a vu et réglé.
    devise: text("devise"),
    montantDeviseCentimes: integer("montant_devise_centimes"),
    tauxChangeMilliemes: integer("taux_change_milliemes"),
  },
  (table) => [
    uniqueIndex("facture_entreprise_numero_unique").on(table.entrepriseId, table.numero),
    index("facture_entreprise_idx").on(table.entrepriseId),
    index("facture_statut_idx").on(table.statut),
    index("facture_contact_idx").on(table.contactId),
    index("facture_assigne_a_idx").on(table.assigneAId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const ligneFacture = pgTable(
  "ligne_facture",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    factureId: text("facture_id")
      .notNull()
      .references(() => facture.id),
    // Copié depuis ligne_devis à l'acceptation — permet le mouvement de
    // stock (échange du 2026-09-07, voir accepterDevis()).
    produitId: text("produit_id").references(() => produit.id),
    designation: text("designation").notNull(),
    quantite: numeric("quantite", { precision: 10, scale: 2, mode: "number" }).notNull(),
    prixUnitaire: integer("prix_unitaire").notNull(),
    tauxTVA: numeric("taux_tva", { precision: 5, scale: 2, mode: "number" }).notNull().default(19.25),
  },
  (table) => [
    index("ligne_facture_entreprise_idx").on(table.entrepriseId),
    index("ligne_facture_facture_idx").on(table.factureId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Extensions Ventes (échange du 2026-09-07) — Bon de commande client (Sales
// Order) : chemin alternatif additif au Devis existant, pas une étape
// obligatoire imposée entre Devis et Facture (le pont Devis → Facture déjà
// construit, accepterDevis(), reste inchangé). NOTRE numéro
// (genererNumeroBonCommandeVente), aucune écriture comptable ni mouvement de
// stock à la création (engagement, pas encore une vente réalisée — miroir
// exact du Bon de commande fournisseur côté Achats).
export const statutBonCommandeVente = pgEnum("statut_bon_commande_vente", ["BROUILLON", "FACTURE", "ANNULE"]);

export const bonCommandeVente = pgTable(
  "bon_commande_vente",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    // Dépôt d'où sort (vente) ou où entre (achat) le stock de ce document ; nul = le dépôt principal (priorité 1.3, 2026-11-02).
    depotId: text("depot_id").references(() => depot.id),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    numero: text("numero").notNull(),
    // Découplage Books/CRM (échange du 2026-09-07) — voir devis.dealId/contactId.
    dealId: text("deal_id").references(() => deal.id),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id),
    compteId: text("compte_id").references(() => compteClient.id),
    assigneAId: text("assigne_a_id")
      .notNull()
      .references(() => utilisateur.id),
    statut: statutBonCommandeVente("statut").notNull().default("BROUILLON"),
    dateCommande: timestamp("date_commande").notNull().defaultNow(),
    montantHT: integer("montant_ht").notNull(),
    montantTVA: integer("montant_tva").notNull().default(0),
    montantTTC: integer("montant_ttc").notNull(),
    // Renseigné à la conversion en Facture — jamais réutilisé pour une
    // deuxième conversion (voir convertirBonCommandeVenteEnFacture()).
    factureId: text("facture_id").references(() => facture.id),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("bon_commande_vente_entreprise_idx").on(table.entrepriseId),
    index("bon_commande_vente_deal_idx").on(table.dealId),
    index("bon_commande_vente_contact_idx").on(table.contactId),
    index("bon_commande_vente_assigne_a_idx").on(table.assigneAId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const ligneBonCommandeVente = pgTable(
  "ligne_bon_commande_vente",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    bonCommandeVenteId: text("bon_commande_vente_id")
      .notNull()
      .references(() => bonCommandeVente.id),
    produitId: text("produit_id").references(() => produit.id),
    designation: text("designation").notNull(),
    quantite: numeric("quantite", { precision: 10, scale: 2, mode: "number" }).notNull(),
    prixUnitaire: integer("prix_unitaire").notNull(),
    tauxTVA: numeric("taux_tva", { precision: 5, scale: 2, mode: "number" }).notNull().default(19.25),
  },
  (table) => [
    index("ligne_bon_commande_vente_entreprise_idx").on(table.entrepriseId),
    index("ligne_bon_commande_vente_bcv_idx").on(table.bonCommandeVenteId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const frequenceFactureRecurrente = pgEnum("frequence_facture_recurrente", ["MENSUEL", "TRIMESTRIEL", "ANNUEL"]);
export const statutFactureRecurrente = pgEnum("statut_facture_recurrente", ["ACTIF", "EN_PAUSE", "TERMINE"]);

/**
 * Extensions Ventes (échange du 2026-09-07) — un modèle de facturation
 * récurrente (Recurring Invoice chez Zoho Books) : un profil sans numéro
 * propre (ce n'est pas un document financier, seulement un générateur), qui
 * produit une vraie Facture numérotée (genererNumeroFacture(), même série
 * que toute autre facture) à chaque échéance atteinte. Le worker
 * (verifier-factures-recurrentes, cron quotidien) avance
 * prochaineDateGeneration et bascule le statut à TERMINE une fois dateFin
 * dépassée — voir src/lib/facturation/recurrence.ts.
 */
export const factureRecurrente = pgTable(
  "facture_recurrente",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    // Dépôt d'où sort (vente) ou où entre (achat) le stock de ce document ; nul = le dépôt principal (priorité 1.3, 2026-11-02).
    depotId: text("depot_id").references(() => depot.id),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    // Découplage Books/CRM (échange du 2026-09-07) — voir devis.dealId/contactId.
    dealId: text("deal_id").references(() => deal.id),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id),
    compteId: text("compte_id").references(() => compteClient.id),
    assigneAId: text("assigne_a_id")
      .notNull()
      .references(() => utilisateur.id),
    libelle: text("libelle").notNull(),
    frequence: frequenceFactureRecurrente("frequence").notNull(),
    statut: statutFactureRecurrente("statut").notNull().default("ACTIF"),
    dateDebut: timestamp("date_debut").notNull(),
    dateFin: timestamp("date_fin"),
    prochaineDateGeneration: timestamp("prochaine_date_generation").notNull(),
    montantHT: integer("montant_ht").notNull(),
    montantTVA: integer("montant_tva").notNull().default(0),
    montantTTC: integer("montant_ttc").notNull(),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("facture_recurrente_entreprise_idx").on(table.entrepriseId),
    index("facture_recurrente_deal_idx").on(table.dealId),
    index("facture_recurrente_prochaine_generation_idx").on(table.prochaineDateGeneration),
    index("facture_recurrente_contact_idx").on(table.contactId),
    index("facture_recurrente_assigne_a_idx").on(table.assigneAId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const ligneFactureRecurrente = pgTable(
  "ligne_facture_recurrente",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    factureRecurrenteId: text("facture_recurrente_id")
      .notNull()
      .references(() => factureRecurrente.id),
    produitId: text("produit_id").references(() => produit.id),
    designation: text("designation").notNull(),
    quantite: numeric("quantite", { precision: 10, scale: 2, mode: "number" }).notNull(),
    prixUnitaire: integer("prix_unitaire").notNull(),
    tauxTVA: numeric("taux_tva", { precision: 5, scale: 2, mode: "number" }).notNull().default(19.25),
  },
  (table) => [
    index("ligne_facture_recurrente_entreprise_idx").on(table.entrepriseId),
    index("ligne_facture_recurrente_fr_idx").on(table.factureRecurrenteId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const statutRecuVente = pgEnum("statut_recu_vente", ["EMISE", "ANNULE"]);

/**
 * Extensions Ventes, Reçus de vente (Sales Receipts, échange du 2026-09-07)
 * — une vente encaissée intégralement et immédiatement (Mobile Money,
 * espèces...), qui ne passe jamais par le compte Clients (411000) ni par le
 * cycle Facture/Paiement : contrairement à accepterDevis()/
 * convertirBonCommandeVenteEnFacture(), voir genererEcrituresRecuVente() qui
 * débite directement la trésorerie. Numérotation propre (genererNumeroRecuVente(),
 * préfixe "REC"), jamais mêlée à la série des Factures.
 */
export const recuVente = pgTable(
  "recu_vente",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    // Dépôt d'où sort (vente) ou où entre (achat) le stock de ce document ; nul = le dépôt principal (priorité 1.3, 2026-11-02).
    depotId: text("depot_id").references(() => depot.id),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    numero: text("numero").notNull(),
    // Découplage Books/CRM (échange du 2026-09-07) — voir devis.dealId/contactId.
    dealId: text("deal_id").references(() => deal.id),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id),
    compteId: text("compte_id").references(() => compteClient.id),
    assigneAId: text("assigne_a_id")
      .notNull()
      .references(() => utilisateur.id),
    statut: statutRecuVente("statut").notNull().default("EMISE"),
    dateEmission: timestamp("date_emission").notNull().defaultNow(),
    montantHT: integer("montant_ht").notNull(),
    montantTVA: integer("montant_tva").notNull().default(0),
    montantTTC: integer("montant_ttc").notNull(),
    moyenPaiement: moyenPaiement("moyen_paiement").notNull(),
    referenceTransaction: text("reference_transaction"), // renvoyée par le prestataire de paiement — absente en saisie manuelle, comme paiement.referenceTransaction
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("recu_vente_entreprise_numero_unique").on(table.entrepriseId, table.numero),
    index("recu_vente_entreprise_idx").on(table.entrepriseId),
    index("recu_vente_deal_idx").on(table.dealId),
    index("recu_vente_contact_idx").on(table.contactId),
    index("recu_vente_assigne_a_idx").on(table.assigneAId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const ligneRecuVente = pgTable(
  "ligne_recu_vente",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    recuVenteId: text("recu_vente_id")
      .notNull()
      .references(() => recuVente.id),
    produitId: text("produit_id").references(() => produit.id),
    designation: text("designation").notNull(),
    quantite: numeric("quantite", { precision: 10, scale: 2, mode: "number" }).notNull(),
    prixUnitaire: integer("prix_unitaire").notNull(),
    tauxTVA: numeric("taux_tva", { precision: 5, scale: 2, mode: "number" }).notNull().default(19.25),
  },
  (table) => [
    index("ligne_recu_vente_entreprise_idx").on(table.entrepriseId),
    index("ligne_recu_vente_rv_idx").on(table.recuVenteId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const statutFactureAcompte = pgEnum("statut_facture_acompte", ["EMISE", "PAYEE", "APPLIQUEE", "ANNULEE"]);

/**
 * Extensions Ventes, Factures d'acompte (Retainer Invoices, échange du
 * 2026-09-07) — une avance demandée avant livraison. Pas de lignes ni de
 * TVA (une avance n'est jamais du chiffre d'affaires tant qu'elle n'est pas
 * appliquée sur une vraie Facture, qui porte sa propre ventilation HT/TVA) :
 * juste un montant. Cycle de vie : EMISE (créée, rien n'a encore été
 * encaissé) → PAYEE (encaissée, comptabilisée comme une dette envers le
 * client sur 419100, montantRestant = montant) → APPLIQUEE (montantRestant
 * tombé à zéro, appliquée en une ou plusieurs fois) ; ANNULEE uniquement
 * depuis EMISE (voir annulerFactureAcompte() — une fois encaissée, annuler
 * nécessiterait un remboursement, hors périmètre). Simplification connue,
 * cohérente avec le reste du module : une application ne couvre qu'une
 * Facture DONT le montant TTC est intégralement couvert par
 * montantRestant (pas de paiement partiel d'une Facture, déjà non
 * implémenté ailleurs dans ce produit) — voir
 * src/lib/actions/facture-acompte.ts.
 */
export const factureAcompte = pgTable(
  "facture_acompte",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    numero: text("numero").notNull(),
    // Découplage Books/CRM (échange du 2026-09-07) — voir devis.dealId/contactId.
    dealId: text("deal_id").references(() => deal.id),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id),
    compteId: text("compte_id").references(() => compteClient.id),
    assigneAId: text("assigne_a_id")
      .notNull()
      .references(() => utilisateur.id),
    statut: statutFactureAcompte("statut").notNull().default("EMISE"),
    dateEmission: timestamp("date_emission").notNull().defaultNow(),
    montant: integer("montant").notNull(),
    // Significatif seulement à partir de PAYEE (initialisé à `montant` dès la
    // création pour simplifier le schéma, mais ignoré tant que le statut
    // reste EMISE).
    montantRestant: integer("montant_restant").notNull(),
    moyenPaiement: moyenPaiement("moyen_paiement"), // renseigné seulement à l'encaissement
    referenceTransaction: text("reference_transaction"),
    dateEncaissement: timestamp("date_encaissement"),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("facture_acompte_entreprise_numero_unique").on(table.entrepriseId, table.numero),
    index("facture_acompte_entreprise_idx").on(table.entrepriseId),
    index("facture_acompte_deal_idx").on(table.dealId),
    index("facture_acompte_contact_idx").on(table.contactId),
    index("facture_acompte_assigne_a_idx").on(table.assigneAId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const paiement = pgTable(
  "paiement",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    factureId: text("facture_id")
      .notNull()
      .references(() => facture.id),
    montant: integer("montant").notNull(),
    moyenPaiement: moyenPaiement("moyen_paiement").notNull(),
    referenceTransaction: text("reference_transaction"), // renvoyée par le prestataire de paiement — absente en saisie manuelle
    saisiParId: text("saisi_par_id").references(() => utilisateur.id), // traçabilité d'un pointage manuel
    datePaiement: timestamp("date_paiement").notNull().defaultNow(),
    // Rapprochement bancaire (Palier 4, section 4) — renseigné quand ce
    // paiement a été confirmé comme correspondant à une ligne d'un relevé
    // bancaire importé, voir src/lib/comptabilite/rapprochement.ts.
    rapprocheLe: timestamp("rapproche_le"),
  },
  (table) => [
    index("paiement_entreprise_idx").on(table.entrepriseId),
    index("paiement_facture_idx").on(table.factureId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Paiement en ligne CinetPay (préparé le 2026-09-14, migré vers le SDK
// cinetpay-js le 2026-09-18 — package officiel, API v1) — une ligne par
// tentative, créée avant l'appel à l'API CinetPay (genererLienPaiement())
// pour servir d'ancrage retrouvable par le webhook de notification (route
// publique, sans session).
//
// Carve-out de lecture anonyme, même patron que `invitation` : l'API v1 de
// CinetPay impose merchantTransactionId ≤ 30 caractères, ce qui exclut le
// préfixage `${entrepriseId}__${id}` utilisé par l'ancienne API v2 (deux
// cuid2 de 24 caractères dépassent largement la limite). Le `id` de cette
// table (cuid2, 24 caractères) sert donc tel quel de merchantTransactionId,
// et le webhook retrouve l'entrepriseId par une lecture anonyme (policy
// ci-dessous), avant d'ouvrir avecEntreprise() pour la mise à jour — jamais
// l'inverse. Écriture toujours stricte.

// Compte ElyonPay PROPRE à chaque entreprise (2026-11-20) : les paiements Mobile Money de ses clients vont directement sur ce compte, Vertex One ne détient jamais ces fonds.
// La clé d'API est un secret : chiffrée (AES-256-GCM, voir src/lib/boutique/chiffrement.ts), jamais renvoyée au navigateur ; seuls ses 4 derniers caractères sont gardés en clair
// pour l'affichage. Une seule ligne par entreprise. RLS stricte, SANS lecture anonyme : relire un paiement relit ce compte via avecEntreprise() avec l'entreprise de la tentative.
// Demande de révision d'un devis par le client (2026-11-21) : depuis son lien public, il avance ses arguments (prix, délai, périmètre…) et demande
// que le devis soit revu. Traitée (traiteLe) quand l'équipe modifie le devis. Jamais lue en anonyme : via avecEntreprise(entrepriseId du lien).
export const demandeRevisionDevis = pgTable(
  "demande_revision_devis",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    devisId: text("devis_id")
      .notNull()
      .references(() => devis.id),
    message: text("message").notNull(),
    // Contre-proposition facultative du client : montant TTC qu'il propose (FCFA, jamais supérieur au devis) et autres conditions (délai, paiement…).
    contreMontant: integer("contre_montant"),
    contreConditions: text("contre_conditions"),
    clientIp: text("client_ip"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    traiteLe: timestamp("traite_le"),
  },
  (table) => [
    index("demande_revision_devis_devis_idx").on(table.devisId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const compteElyonpay = pgTable(
  "compte_elyonpay",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    marchandId: integer("marchand_id").notNull(),
    nomMarchand: text("nom_marchand").notNull(), // nom affiché au payeur sur son téléphone
    configChiffree: text("config_chiffree").notNull(), // { cle }
    cleFin: text("cle_fin").notNull(),
    statut: text("statut").notNull().default("ACTIF"), // "ACTIF" | "ERREUR" (clé refusée par ElyonPay : paiement en ligne suspendu jusqu'à la reconnexion)
    derniereErreur: text("derniere_erreur"),
    verifieLe: timestamp("verifie_le"),
    creeParId: text("cree_par_id").references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    modifieLe: timestamp("modifie_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("compte_elyonpay_entreprise_unique").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const tentativePaiementFacture = pgTable(
  "tentative_paiement_facture",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    factureId: text("facture_id")
      .notNull()
      .references(() => facture.id),
    montant: integer("montant").notNull(),
    statut: statutTentativePaiement("statut").notNull().default("EN_ATTENTE"),
    // Paiement direct (2026-10-25, comme l'abonnement) : payToken renvoyé à l'initiation, pour relire activement le statut.
    payToken: text("pay_token"),
    raisonEchec: text("raison_echec"), // raison donnée par le prestataire (solde insuffisant, expirée…), expliquée au client
    // Sur quel compte ElyonPay la tentative a été faite (2026-11-20) : "ENTREPRISE" = le compte de l'entreprise elle-même (compte_elyonpay), l'argent va directement chez
    // elle ; "PLATEFORME" = l'ancien circuit (compte de Vertex One, variables d'environnement), gardé seulement pour relire les tentatives d'avant ce changement.
    compte: text("compte").notNull().default("PLATEFORME"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    confirmeLe: timestamp("confirme_le"),
  },
  (table) => [
    index("tentative_paiement_facture_entreprise_idx").on(table.entrepriseId),
    index("tentative_paiement_facture_facture_idx").on(table.factureId),
    pgPolicy("isolation_entreprise_lecture", {
      for: "select",
      // nullif(..., '') IS NULL plutôt que IS NULL seul — voir CLAUDE.md
      // (current_setting renvoie '' et non NULL sur une connexion fraîche).
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true) OR nullif(current_setting('app.entreprise_id', true), '') IS NULL`,
    }),
    pgPolicy("isolation_entreprise_ecriture", {
      for: "insert",
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("isolation_entreprise_modification", {
      for: "update",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("isolation_entreprise_suppression", {
      for: "delete",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Paiement d'abonnement plateforme CinetPay (2026-09-14) — même patron que
// tentativePaiementFacture, mais un flux d'argent différent (le tenant paie
// Vertex One lui-même, pas un de ses propres clients) : table et webhook
// séparés plutôt qu'un mécanisme générique à discriminant (voir
// src/lib/actions/abonnement.ts / src/lib/paiement/confirmation.ts).
// Carve-out de lecture anonyme, même patron que `invitation` et
// tentativePaiementFacture (voir son commentaire ci-dessus pour le détail :
// migration cinetpay-js du 2026-09-18, limite de 30 caractères sur
// merchantTransactionId). Écriture toujours stricte.
export const tentativePaiementAbonnement = pgTable(
  "tentative_paiement_abonnement",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    montant: integer("montant").notNull(),
    // Mois couverts par ce paiement (2026-10-31) : 1 (mensuel) ou 12 (formule annuelle). Fixé par le serveur à la création de la
    // tentative, jamais lu depuis le navigateur : la confirmation en tire la nouvelle échéance (voir prochaineEcheanceApresPaiement).
    mois: integer("mois").notNull().default(1),
    statut: statutTentativePaiement("statut").notNull().default("EN_ATTENTE"),
    // Paiement direct : identifiant de transaction renvoyé à l'initiation (nom historique « payToken » : c'était celui d'Aangaraa Pay, c'est
    // maintenant l'`uuid` ElyonPay), conservé pour la relecture active (voir relireEtConfirmerAbonnement() dans
    // src/lib/paiement/confirmation.ts) : aucun webhook n'est documenté pour ce mode.
    payToken: text("pay_token"),
    // Pourquoi le paiement a échoué (2026-10-13), tel que le prestataire le dit : "SOLDE_OU_COMPTE" | "EXPIRE" | "ANNULE" | "AUTRE".
    raisonEchec: text("raison_echec"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    confirmeLe: timestamp("confirme_le"),
  },
  (table) => [
    index("tentative_paiement_abonnement_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise_lecture", {
      for: "select",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true) OR nullif(current_setting('app.entreprise_id', true), '') IS NULL`,
    }),
    pgPolicy("isolation_entreprise_ecriture", {
      for: "insert",
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("isolation_entreprise_modification", {
      for: "update",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("isolation_entreprise_suppression", {
      for: "delete",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Console interne plateforme (2026-09-14) — journal d'audit des actions
// manuelles du staff Vertex One sur l'abonnement d'une entreprise (prolonger
// l'essai, réactiver, suspendre — voir src/lib/actions/plateforme.ts).
// Écrite dans la MÊME transaction avecEntreprise() que la mutation qu'elle
// trace, jamais séparément. RLS strictement standard, comme
// tentativePaiementAbonnement — aucune dérogation nécessaire, cette table
// n'est jamais lue anonymement ni depuis un webhook externe.
export const journalActionPlateforme = pgTable(
  "journal_action_plateforme",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    staffEmail: text("staff_email").notNull(),
    action: text("action").notNull(), // "ESSAI_ETENDU" | "REACTIVE_MANUELLEMENT" | "SUSPENDU_MANUELLEMENT"
    details: text("details"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("journal_action_plateforme_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Équipe de la console interne plateforme (2026-10-26) : collaborateurs ajoutés PAR LE PROPRIÉTAIRE (les emails de PLATEFORME_ADMINS) pour gérer Vertex One
// avec lui. Table de niveau plateforme, sans `entrepriseId` ni RLS — même statut que `groupe` : elle ne porte aucune donnée d'entreprise cliente, seulement
// l'email de collègues déjà titulaires d'un compte, et n'est lue et écrite que par des fonctions gardées (src/lib/plateforme/equipe.ts). Une révocation
// garde la ligne (qui l'a ajouté, quand, qui l'a retiré) : c'est la trace de ce que le propriétaire a décidé.
export const membrePlateforme = pgTable("membre_plateforme", {
  id: text("id").primaryKey().$defaultFn(() => createId()),
  email: text("email").notNull().unique(), // toujours en minuscules
  ajouteParEmail: text("ajoute_par_email").notNull(),
  ajouteLe: timestamp("ajoute_le").notNull().defaultNow(),
  revoqueLe: timestamp("revoque_le"),
  revoqueParEmail: text("revoque_par_email"),
});

// Une facture n'est jamais supprimée, quel que soit le rôle (règle posée au
// Palier 0) — une annulation crée cette trace à la place.
export const avoirFacture = pgTable(
  "avoir_facture",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    factureId: text("facture_id")
      .notNull()
      .unique()
      .references(() => facture.id),
    motif: text("motif").notNull(),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("avoir_facture_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Avoir client (2026-11-02) : retour de marchandises ou geste commercial sur UNE partie d'une facture. Contrairement à l'annulation
// totale (avoir_facture ci-dessus), il porte sur des lignes précises et des quantités précises, réduit le montant restant dû de la
// facture (jamais sa fiche d'origine, qui ne change pas), contre-passe la vente de ces lignes en comptabilité et remet les articles en
// stock quand on le décide ligne par ligne (un article cassé ne se remet pas en stock).
export const avoirClient = pgTable(
  "avoir_client",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    factureId: text("facture_id")
      .notNull()
      .references(() => facture.id),
    numero: text("numero").notNull(), // "AV-2026-000001" — série propre, sans trou
    motif: text("motif").notNull(),
    montantHT: integer("montant_ht").notNull(),
    montantTVA: integer("montant_tva").notNull(),
    montantTTC: integer("montant_ttc").notNull(),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("avoir_client_entreprise_numero_unique").on(table.entrepriseId, table.numero),
    index("avoir_client_entreprise_idx").on(table.entrepriseId),
    index("avoir_client_facture_idx").on(table.factureId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const ligneAvoirClient = pgTable(
  "ligne_avoir_client",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    avoirId: text("avoir_id")
      .notNull()
      .references(() => avoirClient.id),
    // La ligne de la facture que cet avoir crédite (jamais plus que ce qui a été facturé, tous avoirs confondus).
    ligneFactureId: text("ligne_facture_id")
      .notNull()
      .references(() => ligneFacture.id),
    produitId: text("produit_id").references(() => produit.id),
    designation: text("designation").notNull(),
    quantite: numeric("quantite", { precision: 10, scale: 2, mode: "number" }).notNull(),
    prixUnitaire: integer("prix_unitaire").notNull(),
    tauxTVA: numeric("taux_tva", { precision: 5, scale: 2, mode: "number" }).notNull(),
    // Vrai : les articles reviennent en stock (retour en bon état). Faux : geste commercial ou article inutilisable.
    remettreEnStock: boolean("remettre_en_stock").notNull().default(false),
  },
  (table) => [
    index("ligne_avoir_client_entreprise_idx").on(table.entrepriseId),
    index("ligne_avoir_client_avoir_idx").on(table.avoirId),
    index("ligne_avoir_client_ligne_facture_idx").on(table.ligneFactureId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Palier 2 — voir docs/palier-2-projets-dossiers-specification-technique.md
// Dossier (permanent, un par client) et Projet (borné dans le temps,
// plusieurs par dossier) sont deux entités distinctes — voir section 1 du
// document : un client fidèle qui recommande garde le même Dossier et
// n'accumule que de nouveaux Projets.
export const statutDossier = pgEnum("statut_dossier", ["ACTIF", "ARCHIVE"]);
export const statutProjet = pgEnum("statut_projet", ["A_FAIRE", "EN_COURS", "EN_REVISION", "TERMINE", "ANNULE"]);
export const statutTache = pgEnum("statut_tache", ["A_FAIRE", "EN_COURS", "TERMINEE"]);

export const dossier = pgTable(
  "dossier",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id),
    titre: text("titre").notNull(),
    statut: statutDossier("statut").notNull().default("ACTIF"),
    responsableId: text("responsable_id")
      .notNull()
      .references(() => utilisateur.id),
    dateOuverture: timestamp("date_ouverture").notNull().defaultNow(),
    // Palier 3, section 9 — loi camerounaise de protection des données
    // personnelles (déjà en vigueur, période de transition achevée le
    // 23/06/2026) : consentement explicite requis avant tout stockage de
    // pièce sensible (PIECE_IDENTITE/DONNEES_SANTE). Nullable : l'absence de
    // valeur signale "consentement non recueilli", affichée à l'utilisateur
    // plutôt que bloquante (le produit ne se substitue pas à la diligence
    // du client).
    consentementDonneesLe: timestamp("consentement_donnees_le"),
  },
  (table) => [
    uniqueIndex("dossier_entreprise_contact_unique").on(table.entrepriseId, table.contactId),
    index("dossier_entreprise_idx").on(table.entrepriseId),
    index("dossier_responsable_idx").on(table.responsableId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// entrepriseId dénormalisé ici (déductible de dossier.entrepriseId) — choix
// délibéré du document source (section 2, note) pour que la politique RLS
// et les filtres de portée s'appliquent directement, sans remonter au
// Dossier parent dans chaque requête.
export const projet = pgTable(
  "projet",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    dossierId: text("dossier_id")
      .notNull()
      .references(() => dossier.id),
    titre: text("titre").notNull(),
    description: text("description"),
    statut: statutProjet("statut").notNull().default("A_FAIRE"),
    devisOrigineId: text("devis_origine_id").references(() => devis.id),
    responsablePrincipalId: text("responsable_principal_id")
      .notNull()
      .references(() => utilisateur.id),
    dateDebut: timestamp("date_debut"),
    dateEcheance: timestamp("date_echeance"),
    // Suivi des heures (échange du 2026-09-07) — pré-remplit le formulaire
    // d'une nouvelle entrée de temps, jamais imposé : chaque entrée garde son
    // propre tauxHoraire, modifiable au cas par cas.
    tauxHoraireParDefaut: integer("taux_horaire_par_defaut"),
    // Échappatoire volontaire (Palier 0, section Creator) — pas de forme
    // imposée, jamais lu par une contrainte métier du produit lui-même.
    champsPersonnalises: json("champs_personnalises"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("projet_entreprise_idx").on(table.entrepriseId),
    index("projet_dossier_idx").on(table.dossierId),
    index("projet_responsable_idx").on(table.responsablePrincipalId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// entrepriseId ajouté ici alors que le sketch initial du document ne le
// prévoyait que via projet.entrepriseId — même raisonnement que
// ligneDevis/ligneFacture au Palier 1 (voir CLAUDE.md, "sans exception") :
// une politique RLS directe sur la table plutôt qu'une sous-requête vers le
// Projet parent à chaque lecture/écriture.
export const tache = pgTable(
  "tache",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    projetId: text("projet_id")
      .notNull()
      .references(() => projet.id),
    titre: text("titre").notNull(),
    statut: statutTache("statut").notNull().default("A_FAIRE"),
    assigneAId: text("assigne_a_id")
      .notNull()
      .references(() => utilisateur.id),
    echeance: timestamp("echeance"),
    ordre: integer("ordre").notNull().default(0),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    // Renseignée automatiquement au passage à TERMINEE — sert de base au
    // suivi d'équipe du Palier 5, jamais saisie manuellement.
    termineeLe: timestamp("terminee_le"),
  },
  (table) => [
    index("tache_entreprise_idx").on(table.entrepriseId),
    index("tache_projet_idx").on(table.projetId),
    index("tache_assigne_idx").on(table.assigneAId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Suivi des heures (Time Tracking, échange du 2026-09-07) — une entrée de
 * temps enregistrée par un utilisateur sur un Projet, éventuellement une
 * Tâche précise. `facturable`/`tauxHoraire` déterminent si et comment elle
 * alimente une Facture (voir genererFactureDepuisHeures(),
 * src/lib/actions/entree-temps.ts) : jamais du chiffre d'affaires tant
 * qu'elle n'a pas été effectivement facturée (`factureId` renseigné à ce
 * moment, jamais réutilisable pour une deuxième facture — même patron que
 * bonCommandeVente.factureId). Comme Projet, aucun `contactId` propre : le
 * client facturable se retrouve via `projet.dossierId → dossier.contactId`.
 * Module de permission réutilisé : "PROJETS" (comme Tache), pas de nouveau
 * module dédié.
 */
export const entreeTemps = pgTable(
  "entree_temps",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    projetId: text("projet_id")
      .notNull()
      .references(() => projet.id),
    tacheId: text("tache_id").references(() => tache.id),
    utilisateurId: text("utilisateur_id")
      .notNull()
      .references(() => utilisateur.id),
    date: timestamp("date").notNull(),
    dureeHeures: numeric("duree_heures", { precision: 5, scale: 2, mode: "number" }).notNull(),
    facturable: boolean("facturable").notNull().default(true),
    tauxHoraire: integer("taux_horaire").notNull().default(0), // FCFA/heure, 0 si non facturable ou taux non renseigné
    note: text("note"),
    factureId: text("facture_id").references(() => facture.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("entree_temps_entreprise_idx").on(table.entrepriseId),
    index("entree_temps_projet_idx").on(table.projetId),
    index("entree_temps_utilisateur_idx").on(table.utilisateurId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Minuteur démarrer/arrêter (échange du 2026-09-07, comparaison avec la
 * feuille de temps Zoho Books) — une ligne = un minuteur EN COURS pour un
 * utilisateur, supprimée dès l'arrêt (qui crée alors la véritable ligne
 * `entreeTemps` correspondante, voir arreterMinuteur(),
 * src/lib/actions/minuteur.ts) ou l'annulation (suppression sans création).
 * `uniqueIndex` sur `utilisateurId` : un seul minuteur actif par
 * utilisateur, contrainte posée en base (pas seulement vérifiée en
 * application) contre une course concurrente sur un double démarrage.
 */
export const minuteurActif = pgTable(
  "minuteur_actif",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    utilisateurId: text("utilisateur_id")
      .notNull()
      .references(() => utilisateur.id),
    projetId: text("projet_id")
      .notNull()
      .references(() => projet.id),
    tacheId: text("tache_id").references(() => tache.id),
    demarreLe: timestamp("demarre_le").notNull().defaultNow(),
    note: text("note"),
  },
  (table) => [
    uniqueIndex("minuteur_actif_utilisateur_unique").on(table.utilisateurId),
    index("minuteur_actif_entreprise_idx").on(table.entrepriseId),
    index("minuteur_actif_projet_idx").on(table.projetId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Rattaché soit à un Dossier (historique de la relation client dans son
// ensemble), soit à un Projet précis, jamais aux deux à la fois — contrôle
// fait à la couche action (src/lib/actions/dossier.ts /projet.ts), pas par
// une contrainte SQL, cohérent avec le reste du produit qui ne valide pas
// ce genre de règle en base. entrepriseId ajouté pour la même raison que
// tache ci-dessus.
export const commentaire = pgTable(
  "commentaire",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    dossierId: text("dossier_id").references(() => dossier.id),
    projetId: text("projet_id").references(() => projet.id),
    auteurId: text("auteur_id")
      .notNull()
      .references(() => utilisateur.id),
    contenu: text("contenu").notNull(),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("commentaire_entreprise_idx").on(table.entrepriseId),
    index("commentaire_dossier_idx").on(table.dossierId),
    index("commentaire_projet_idx").on(table.projetId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Modèle de message personnalisable pour l'envoi de devis/factures par
// email — un modèle par type et par entreprise. Si absent (entreprise qui
// n'a jamais personnalisé), l'envoi utilise un modèle par défaut codé dans
// src/lib/email/modeles.ts plutôt que d'exiger une configuration préalable.
export const modeleEmail = pgTable(
  "modele_email",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    type: typeModeleEmail("type").notNull(),
    objet: text("objet").notNull(),
    corps: text("corps").notNull(),
  },
  (table) => [
    uniqueIndex("modele_email_entreprise_type_unique").on(table.entrepriseId, table.type),
    index("modele_email_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Palier 3 — voir docs/palier-3-collaboration-interne-specification-technique.md
// La messagerie ne stocke pas les messages ici (délégué à un prestataire de
// chat externe, ex. Stream Chat — voir src/lib/chat/client.ts) : cette
// table ne conserve que la correspondance entre un Projet et le canal créé
// chez ce prestataire.
export const typeCanal = pgEnum("type_canal", ["PROJET", "EQUIPE", "LIBRE", "DIRECT", "PRIVE"]);
export const categorieDocument = pgEnum("categorie_document", [
  "GENERAL",
  "PIECE_IDENTITE",
  "DONNEES_SANTE",
  "AUTRE_SENSIBLE",
]);

export const canal = pgTable(
  "canal",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(),
    type: typeCanal("type").notNull(),
    projetId: text("projet_id").references(() => projet.id),
    // Préfixé par entrepriseId (section 3) — jamais le seul rempart contre
    // une fuite entre entreprises côté prestataire, mais la seule
    // protection possible puisque le prestataire ne connaît pas nos
    // entreprises. Unique : un canal externe ne correspond jamais qu'à une
    // seule ligne ici.
    idFournisseurChat: text("id_fournisseur_chat").notNull().unique(),
    // Créateur d'un groupe privé (2026-09-20) : seul lui ajoute ou retire des membres. Null pour les autres canaux.
    creeParId: text("cree_par_id").references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("canal_entreprise_idx").on(table.entrepriseId),
    index("canal_projet_idx").on(table.projetId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// One Chat intégré (2026-09-20) : les messages vivent dans notre base, cloisonnés par
// entreprise comme toute donnée métier (RLS standard, aucune lecture anonyme). Un message
// supprimé est conservé mais vidé de son contenu à l'affichage (supprimeLe) : la
// conversation garde son fil.
export const messageCanal = pgTable(
  "message_canal",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    canalId: text("canal_id")
      .notNull()
      .references(() => canal.id),
    auteurId: text("auteur_id")
      .notNull()
      .references(() => utilisateur.id),
    contenu: text("contenu").notNull(),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    // Bougé à chaque changement (suppression) : la mise à jour incrémentale de la
    // conversation lit tout ce qui a changé depuis son dernier passage.
    misAJourLe: timestamp("mis_a_jour_le").notNull().defaultNow(),
    supprimeLe: timestamp("supprime_le"),
    // Pièce jointe (une par message) : image, PDF ou Word/Excel, type vérifié sur les octets. Stockée dans
    // R2 sous l'entrepriseId, jamais servie sans repasser par le contrôle d'accès au canal.
    pieceJointeCle: text("piece_jointe_cle"),
    pieceJointeNom: text("piece_jointe_nom"),
    pieceJointeType: text("piece_jointe_type"),
    pieceJointeTaille: integer("piece_jointe_taille"),
    // Fil de discussion : identifiant du message auquel celui-ci répond (un seul niveau — une réponse ne reçoit pas
    // de réponse). Les réponses n'apparaissent pas dans la chronologie du canal, seulement dans le fil.
    parentId: text("parent_id").references((): AnyPgColumn => messageCanal.id),
    // Réponse à un message précis (citation affichée au-dessus du texte) : toujours un message du MÊME canal,
    // vérifié à l'envoi. Indépendant du fil : le message reste dans la chronologie.
    citeMessageId: text("cite_message_id").references((): AnyPgColumn => messageCanal.id),
    // Posé quand la notification par email d'un message direct a été traitée (envoyée ou inutile) : un message
    // n'est jamais notifié deux fois.
    notifieLe: timestamp("notifie_le"),
  },
  (table) => [
    index("message_canal_entreprise_idx").on(table.entrepriseId),
    index("message_canal_canal_cree_idx").on(table.canalId, table.creeLe),
    index("message_canal_canal_maj_idx").on(table.canalId, table.misAJourLe),
    index("message_canal_parent_idx").on(table.parentId),
    index("message_canal_cite_idx").on(table.citeMessageId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Réaction (emoji) d'un utilisateur à un message : une seule fois par emoji et par personne.
export const reactionMessage = pgTable(
  "reaction_message",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    messageId: text("message_id")
      .notNull()
      .references(() => messageCanal.id),
    utilisateurId: text("utilisateur_id")
      .notNull()
      .references(() => utilisateur.id),
    emoji: text("emoji").notNull(),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("reaction_message_entreprise_idx").on(table.entrepriseId),
    index("reaction_message_message_idx").on(table.messageId),
    uniqueIndex("reaction_message_unique").on(table.messageId, table.utilisateurId, table.emoji),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Personne mentionnée (@Nom) dans un message : sert à la prévenir par email si elle n'a pas lu le canal à temps.
export const mentionMessage = pgTable(
  "mention_message",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    messageId: text("message_id")
      .notNull()
      .references(() => messageCanal.id),
    utilisateurId: text("utilisateur_id")
      .notNull()
      .references(() => utilisateur.id),
    notifieLe: timestamp("notifie_le"),
  },
  (table) => [
    index("mention_message_entreprise_idx").on(table.entrepriseId),
    index("mention_message_utilisateur_idx").on(table.utilisateurId),
    uniqueIndex("mention_message_unique").on(table.messageId, table.utilisateurId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Membres d'un canal PRIVÉ (message direct : seuls ces utilisateurs le voient. Les canaux PROJET, EQUIPE et
// LIBRE n'utilisent pas cette table (leur visibilité vient du projet ou de l'entreprise entière).
export const membreCanal = pgTable(
  "membre_canal",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    canalId: text("canal_id")
      .notNull()
      .references(() => canal.id),
    utilisateurId: text("utilisateur_id")
      .notNull()
      .references(() => utilisateur.id),
  },
  (table) => [
    index("membre_canal_entreprise_idx").on(table.entrepriseId),
    index("membre_canal_utilisateur_idx").on(table.utilisateurId),
    uniqueIndex("membre_canal_canal_utilisateur_unique").on(table.canalId, table.utilisateurId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Dernier passage d'un utilisateur dans un canal — sert à compter les messages non lus.
export const lectureCanal = pgTable(
  "lecture_canal",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    canalId: text("canal_id")
      .notNull()
      .references(() => canal.id),
    utilisateurId: text("utilisateur_id")
      .notNull()
      .references(() => utilisateur.id),
    derniereLectureLe: timestamp("derniere_lecture_le").notNull().defaultNow(),
  },
  (table) => [
    index("lecture_canal_entreprise_idx").on(table.entrepriseId),
    uniqueIndex("lecture_canal_canal_utilisateur_unique").on(table.canalId, table.utilisateurId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Notifications push de One Chat (2026-11) : un appareil (navigateur ou application installée) que la personne a autorisé à
// la prévenir d'un nouveau message, même application fermée. Le point d'accès (endpoint) est une adresse secrète fournie par le
// navigateur : elle ne sort jamais d'un Server Action et n'est jamais renvoyée à un autre utilisateur. Cloisonné par entreprise
// comme toute donnée métier. Une adresse expirée (réponse 404/410 du service de push) est supprimée à l'envoi.
export const abonnementPush = pgTable(
  "abonnement_push",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    utilisateurId: text("utilisateur_id")
      .notNull()
      .references(() => utilisateur.id),
    endpoint: text("endpoint").notNull(),
    cleP256dh: text("cle_p256dh").notNull(),
    cleAuth: text("cle_auth").notNull(),
    // Appareil, pour que la personne reconnaisse ses abonnements (« Chrome · Windows »).
    agent: text("agent"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("abonnement_push_entreprise_idx").on(table.entrepriseId),
    index("abonnement_push_utilisateur_idx").on(table.utilisateurId),
    uniqueIndex("abonnement_push_endpoint_unique").on(table.entrepriseId, table.endpoint),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Réglages de notification de One Chat d'une personne : niveau (TOUT, PRIVE_MENTIONS par défaut, DIRECTS_MENTIONS, AUCUNE),
// son et aperçu du texte. Une ligne par utilisateur ; sans ligne, les valeurs par défaut s'appliquent.
export const preferenceNotification = pgTable(
  "preference_notification",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    utilisateurId: text("utilisateur_id")
      .notNull()
      .references(() => utilisateur.id),
    niveau: text("niveau").notNull().default("PRIVE_MENTIONS"),
    son: boolean("son").notNull().default(true),
    // Faux : la notification dit seulement « Nouveau message » (rien du texte sur un écran verrouillé).
    apercu: boolean("apercu").notNull().default(true),
    misAJourLe: timestamp("mis_a_jour_le").notNull().defaultNow(),
  },
  (table) => [
    index("preference_notification_entreprise_idx").on(table.entrepriseId),
    uniqueIndex("preference_notification_utilisateur_unique").on(table.utilisateurId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Canal mis en sourdine par une personne : plus de notification pour ses messages, sauf si on la mentionne.
export const canalSourdine = pgTable(
  "canal_sourdine",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    utilisateurId: text("utilisateur_id")
      .notNull()
      .references(() => utilisateur.id),
    canalId: text("canal_id")
      .notNull()
      .references(() => canal.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("canal_sourdine_entreprise_idx").on(table.entrepriseId),
    uniqueIndex("canal_sourdine_utilisateur_canal_unique").on(table.utilisateurId, table.canalId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Rattaché soit à un Dossier, soit à un Projet, jamais aux deux (même
// principe que Commentaire au Palier 2, contrôlé à la couche action, pas en
// base — voir docs/palier-2-*, section 9 "écarts réels").
export const document = pgTable(
  "document",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    dossierId: text("dossier_id").references(() => dossier.id),
    projetId: text("projet_id").references(() => projet.id),
    // Nullable, dérivé automatiquement de dossierId à l'insertion quand présent (2026-09-29, voir ajouterDocument,
    // src/lib/actions/document.ts) — rend un document retrouvable directement depuis la fiche Contact, sans
    // dépendre du Dossier optionnel (module Projets/Dossiers) pour la visibilité inter-modules (CRM ↔ Books).
    contactId: text("contact_id").references(() => contact.id),
    categorie: categorieDocument("categorie").notNull().default("GENERAL"),
    nom: text("nom").notNull(),
    // Chemin de l'objet dans Cloudflare R2 — voir src/lib/documents/stockage.ts.
    cleStockage: text("cle_stockage").notNull(),
    typeMime: text("type_mime").notNull(),
    tailleOctets: integer("taille_octets").notNull(),
    televerseParId: text("televerse_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("document_entreprise_idx").on(table.entrepriseId),
    index("document_dossier_idx").on(table.dossierId),
    index("document_projet_idx").on(table.projetId),
    index("document_contact_idx").on(table.contactId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Traçabilité des consultations de documents sensibles — exigée par la loi
// camerounaise de protection des données personnelles (voir docs/palier-3-*,
// section 9). entrepriseId ajouté (absent du sketch initial, qui ne portait
// que documentId) — même raisonnement que Tache/Commentaire au Palier 2 :
// une politique RLS directe plutôt qu'une sous-requête vers Document à
// chaque lecture, et surtout : ce journal doit rester lisible même si le
// Document sensible auquel il se réfère est un jour réellement effacé
// (droit à l'effacement, section 9) — une FK vers document sans ON DELETE
// CASCADE empêcherait justement cet effacement réel.
export const journalAccesDocument = pgTable(
  "journal_acces_document",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    documentId: text("document_id").notNull(),
    utilisateurId: text("utilisateur_id")
      .notNull()
      .references(() => utilisateur.id),
    action: text("action").notNull(), // "consultation" | "telechargement" | "suppression"
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("journal_acces_document_entreprise_idx").on(table.entrepriseId),
    index("journal_acces_document_document_idx").on(table.documentId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Demande de suppression d'un document par quelqu'un qui ne l'a pas ajouté (2026-10-08) : la suppression n'est
// effective qu'après validation de l'Administrateur, qui voit QUI l'a demandée. `documentId` n'est volontairement
// pas une clé étrangère (le document disparaît à l'approbation, la trace de la demande doit rester) ; `documentNom`
// en garde le nom. statut : EN_ATTENTE | APPROUVEE | REFUSEE | SANS_OBJET (document supprimé autrement).
export const demandeSuppressionDocument = pgTable(
  "demande_suppression_document",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    documentId: text("document_id").notNull(),
    documentNom: text("document_nom").notNull(),
    demandeParId: text("demande_par_id")
      .notNull()
      .references(() => utilisateur.id),
    motif: text("motif"),
    statut: text("statut").notNull().default("EN_ATTENTE"),
    traiteParId: text("traite_par_id").references(() => utilisateur.id),
    traiteLe: timestamp("traite_le"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("demande_suppression_document_entreprise_idx").on(table.entrepriseId),
    index("demande_suppression_document_document_idx").on(table.documentId),
    // Une seule demande en attente par document.
    uniqueIndex("demande_suppression_document_attente_unique").on(table.documentId).where(sql`${table.statut} = 'EN_ATTENTE'`),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const annonce = pgTable(
  "annonce",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    auteurId: text("auteur_id")
      .notNull()
      .references(() => utilisateur.id),
    contenu: text("contenu").notNull(),
    epinglee: boolean("epinglee").notNull().default(false),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("annonce_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Pièces jointes d'une annonce (2026-09-21) : jusqu'à cinq par annonce, image, PDF, Word ou Excel, type vérifié sur les
// octets. Stockées dans R2 sous l'entrepriseId, jamais servies sans repasser par le contrôle d'accès (voir
// src/app/app/annonces/fichier/[id]/route.ts).
export const pieceJointeAnnonce = pgTable(
  "piece_jointe_annonce",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    annonceId: text("annonce_id")
      .notNull()
      .references(() => annonce.id),
    cleStockage: text("cle_stockage").notNull(),
    nom: text("nom").notNull(),
    typeMime: text("type_mime").notNull(),
    tailleOctets: integer("taille_octets").notNull(),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("piece_jointe_annonce_entreprise_idx").on(table.entrepriseId),
    index("piece_jointe_annonce_annonce_idx").on(table.annonceId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Palier 4 — voir docs/palier-4-signature-contrats-comptabilite-specification-technique.md
export const typeSignature = pgEnum("type_signature", ["SIMPLE", "CERTIFIEE"]);
export const statutSignature = pgEnum("statut_signature", ["EN_ATTENTE", "SIGNE", "REFUSE", "EXPIRE"]);
export const statutContrat = pgEnum("statut_contrat", ["ACTIF", "EXPIRE", "RESILIE"]);

export const demandeSignature = pgTable(
  "demande_signature",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    documentId: text("document_id")
      .notNull()
      .references(() => document.id),
    type: typeSignature("type").notNull().default("SIMPLE"),
    statut: statutSignature("statut").notNull().default("EN_ATTENTE"),
    // SHA-256 du PDF au moment de l'envoi — preuve qu'il n'a pas été modifié
    // depuis (docs/palier-4-*, section 2). Calculée une fois, jamais recalculée
    // après coup : une différence à la vérification prouverait une altération.
    empreinteDocument: text("empreinte_document").notNull(),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("demande_signature_entreprise_idx").on(table.entrepriseId),
    index("demande_signature_document_idx").on(table.documentId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// entrepriseId ajouté (absent du sketch initial, qui ne portait que
// demandeSignatureId) — même raisonnement que les tables similaires des
// Paliers 2/3 : une politique RLS directe plutôt qu'une sous-requête vers
// DemandeSignature à chaque lecture. jetonAcces : lien unique à durée
// limitée envoyé au signataire, qui n'est pas forcément un Utilisateur du
// système (client final) — pas de FK vers utilisateur.
export const signataire = pgTable(
  "signataire",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    demandeSignatureId: text("demande_signature_id")
      .notNull()
      .references(() => demandeSignature.id),
    nom: text("nom").notNull(),
    telephone: text("telephone").notNull(),
    email: text("email"),
    statut: statutSignature("statut").notNull().default("EN_ATTENTE"),
    // Journal d'audit qui donne sa valeur probatoire à la signature simple
    // (docs/palier-4-*, section 2) — chaque champ ci-dessous est une pièce du
    // faisceau de preuves, jamais un simple clic isolé.
    codeVerificationEnvoye: boolean("code_verification_envoye").notNull().default(false),
    codeVerificationHash: text("code_verification_hash"), // haché, jamais le code en clair
    signeLe: timestamp("signe_le"),
    adresseIP: text("adresse_ip"),
    navigateurUtilisateur: text("navigateur_utilisateur"),
    consentementExplicite: boolean("consentement_explicite").notNull().default(false),
    jetonAcces: text("jeton_acces").notNull().unique(),
    referenceCertificatANTIC: text("reference_certificat_antic"), // uniquement si type CERTIFIEE
    // Refus explicite du signataire (2026-09-20) — quand et pourquoi.
    refuseLe: timestamp("refuse_le"),
    motifRefus: text("motif_refus"),
  },
  (table) => [
    index("signataire_entreprise_idx").on(table.entrepriseId),
    index("signataire_demande_idx").on(table.demandeSignatureId),
    // Lecture permissive quand aucune session n'est active — le signataire
    // accède à sa page de signature via jetonAcces, avant toute session
    // (même modèle que "invitation" au Palier 0). Écriture toujours stricte.
    pgPolicy("isolation_entreprise_lecture", {
      for: "select",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true) OR nullif(current_setting('app.entreprise_id', true), '') IS NULL`,
    }),
    pgPolicy("isolation_entreprise_ecriture", {
      for: "insert",
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("isolation_entreprise_modification", {
      for: "update",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true) OR nullif(current_setting('app.entreprise_id', true), '') IS NULL`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true) OR nullif(current_setting('app.entreprise_id', true), '') IS NULL`,
    }),
    pgPolicy("isolation_entreprise_suppression", {
      for: "delete",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Extension du Document (Palier 3), pas un produit séparé — docs/palier-4-*,
// section 3.
export const contrat = pgTable(
  "contrat",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    dossierId: text("dossier_id")
      .notNull()
      .references(() => dossier.id),
    demandeSignatureId: text("demande_signature_id").references(() => demandeSignature.id),
    titre: text("titre").notNull(),
    dateDebut: timestamp("date_debut").notNull(),
    dateFin: timestamp("date_fin"),
    renouvellementAuto: boolean("renouvellement_auto").notNull().default(false),
    preavisJours: integer("preavis_jours").notNull().default(30),
    statut: statutContrat("statut").notNull().default("ACTIF"),
    // Évite de renvoyer l'alerte d'échéance chaque jour une fois qu'elle a
    // déjà été envoyée une fois pour ce contrat — voir
    // src/lib/contrats/echeances.ts.
    alerteEcheanceEnvoyeeLe: timestamp("alerte_echeance_envoyee_le"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("contrat_entreprise_idx").on(table.entrepriseId),
    index("contrat_dossier_idx").on(table.dossierId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Plan comptable SYSCOHADA — RÉFÉRENTIEL GLOBAL partagé par toutes les
// entreprises, pas une donnée propre à une entreprise cliente (docs/palier-4-*,
// section 4 : "à importer comme données de référence depuis la nomenclature
// officielle"). C'est pourquoi cette table échappe délibérément à la règle
// "toute table porte entrepriseId" (CLAUDE.md) : la nomenclature SYSCOHADA
// est identique pour toutes les entreprises camerounaises, en lecture seule
// pour l'application — comme un enum étendu, jamais une donnée à isoler.
export const compteComptable = pgTable(
  "compte_comptable",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    numero: text("numero").notNull(), // ex: "411000" (Clients), "706000" (Prestations)
    libelle: text("libelle").notNull(),
    classe: integer("classe").notNull(), // 1 à 8, classification SYSCOHADA
    // Compte personnalisé (2026-11-02) : nul = compte du référentiel SYSCOHADA, visible de toutes les entreprises ; renseigné =
    // compte créé par CETTE entreprise, visible d'elle seule (lecture : globaux + les siens ; écriture : les siens uniquement).
    // Un numéro personnalisé ne peut jamais reprendre un numéro du référentiel (contrôlé à la création).
    entrepriseId: text("entreprise_id").references(() => entreprise.id),
  },
  (table) => [
    uniqueIndex("compte_comptable_numero_global_unique").on(table.numero).where(sql`${table.entrepriseId} IS NULL`),
    uniqueIndex("compte_comptable_numero_entreprise_unique").on(table.entrepriseId, table.numero).where(sql`${table.entrepriseId} IS NOT NULL`),
    index("compte_comptable_entreprise_idx").on(table.entrepriseId),
    pgPolicy("compte_lecture", { for: "select", using: sql`${table.entrepriseId} IS NULL OR ${table.entrepriseId} = nullif(current_setting('app.entreprise_id', true), '')` }),
    pgPolicy("compte_creation", { for: "insert", withCheck: sql`${table.entrepriseId} = nullif(current_setting('app.entreprise_id', true), '')` }),
    pgPolicy("compte_modification", { for: "update", using: sql`${table.entrepriseId} = nullif(current_setting('app.entreprise_id', true), '')`, withCheck: sql`${table.entrepriseId} = nullif(current_setting('app.entreprise_id', true), '')` }),
    pgPolicy("compte_suppression", { for: "delete", using: sql`${table.entrepriseId} = nullif(current_setting('app.entreprise_id', true), '')` }),
  ]
).enableRLS();

export const ecritureComptable = pgTable(
  "ecriture_comptable",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    dateEcriture: timestamp("date_ecriture").notNull(),
    libelle: text("libelle").notNull(),
    compteId: text("compte_id")
      .notNull()
      .references(() => compteComptable.id),
    debit: integer("debit").notNull().default(0), // FCFA entier, comme montantHT/TTC au Palier 1
    credit: integer("credit").notNull().default(0),
    // Comptabilité analytique (priorité 4.5) : section (projet, agence…) à laquelle la ligne est rattachée, facultative.
    sectionAnalytiqueId: text("section_analytique_id").references((): AnyPgColumn => sectionAnalytique.id, { onDelete: "set null" }),
    // Traçabilité : quelle facture/quel paiement a généré cette ligne —
    // jamais de FK stricte (une facture n'est jamais supprimée de toute
    // façon, mais l'écriture doit rester lisible même si ce lien venait à
    // manquer un jour).
    factureId: text("facture_id"),
    paiementId: text("paiement_id"),
    // Ajouté pour le cycle Achats (échange du 2026-09-06/07) — même
    // raisonnement que factureId/paiementId ci-dessus : jamais de FK stricte.
    depenseId: text("depense_id"),
    factureFournisseurId: text("facture_fournisseur_id"),
    paiementEffectueId: text("paiement_effectue_id"),
    // Reçus de vente (échange du 2026-09-07) — même raisonnement, jamais de FK stricte.
    recuVenteId: text("recu_vente_id"),
    // Factures d'acompte (échange du 2026-09-07) — même raisonnement, jamais
    // de FK stricte. Une écriture d'application porte à la fois
    // factureAcompteId et factureId, les deux documents étant réellement
    // liés par ce mouvement (voir genererEcrituresApplicationAcompte()).
    factureAcompteId: text("facture_acompte_id"),
    // Journaux manuels (échange du 2026-09-07) — même raisonnement, jamais de
    // FK stricte : une ligne saisie à la main via creerJournalManuel()
    // (src/lib/actions/journal-manuel.ts), regroupée avec les autres lignes
    // du même journalManuel par cet id, jamais réutilisable pour tracer une
    // origine différente.
    journalManuelId: text("journal_manuel_id"),
    // Contre-passation (2026-11-02) : cette ligne annule exactement la ligne d'origine dont elle porte l'identifiant (débit et crédit
    // inversés). Une ligne d'origine ne peut être contre-passée qu'une fois (index unique), jamais une contre-passation elle-même.
    contrepasseId: text("contrepasse_id"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("ecriture_comptable_contrepasse_unique").on(table.contrepasseId).where(sql`${table.contrepasseId} IS NOT NULL`),
    index("ecriture_comptable_entreprise_idx").on(table.entrepriseId),
    index("ecriture_comptable_compte_idx").on(table.compteId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Clôture d'exercice (2026-11-02) : un exercice (année civile) clôturé laisse une trace — son résultat, l'écriture de clôture
// (journal manuel qui solde les comptes de charges et de produits vers 120000/129000) et qui l'a faite. Une seule clôture par exercice.
export const clotureExercice = pgTable(
  "cloture_exercice",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    annee: integer("annee").notNull(),
    dateCloture: timestamp("date_cloture").notNull(),
    // Positif = bénéfice, négatif = perte (FCFA).
    resultatNet: integer("resultat_net").notNull(),
    journalManuelId: text("journal_manuel_id"),
    // Date de verrouillage comptable AVANT la clôture : rétablie si l'exercice est rouvert (priorité 2.2).
    verrouAvant: timestamp("verrou_avant"),
    cloturePar: text("cloture_par")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("cloture_exercice_entreprise_annee_unique").on(table.entrepriseId, table.annee),
    index("cloture_exercice_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Réouverture d'un exercice clôturé (2026-11-02, priorité 2.2) : trace de qui l'a rouvert, quand, pourquoi, et du résultat annulé. Seul le
// dernier exercice clôturé peut être rouvert ; l'écriture de clôture est contre-passée, jamais supprimée.
export const reouvertureExercice = pgTable(
  "reouverture_exercice",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    annee: integer("annee").notNull(),
    motif: text("motif").notNull(),
    resultatAnnule: integer("resultat_annule").notNull(),
    rouvertPar: text("rouvert_par")
      .notNull()
      .references(() => utilisateur.id),
    rouvertLe: timestamp("rouvert_le").notNull().defaultNow(),
  },
  (table) => [
    index("reouverture_exercice_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Journal manuel (Zoho Books > Comptable > "Journaux manuels", échange du
 * 2026-09-07) — une écriture comptable saisie à la main (correction,
 * ajustement de fin de mois), jamais générée automatiquement par une
 * Facture/Dépense/Paiement (voir src/lib/comptabilite/ecritures.ts pour ces
 * cas-là). Une ligne ici = un journal ; ses lignes de débit/crédit vivent
 * dans `ecritureComptable` (journalManuelId), pas dupliquées ici — cette
 * table ne porte que l'en-tête (numéro, libellé, date, auteur).
 */
export const journalManuel = pgTable(
  "journal_manuel",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    numero: text("numero").notNull(),
    libelle: text("libelle").notNull(),
    dateEcriture: timestamp("date_ecriture").notNull(),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("journal_manuel_entreprise_numero_unique").on(table.entrepriseId, table.numero),
    index("journal_manuel_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Immobilisations et amortissements (2026-11-02, priorité 2.5) : registre des biens durables de l'entreprise (matériel, mobilier,
// informatique, transport) et dotation annuelle passée en comptabilité. Amortissement linéaire au prorata du mois d'acquisition ; une
// dotation par bien et par année (index unique), jamais deux fois.
export const immobilisation = pgTable(
  "immobilisation",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    libelle: text("libelle").notNull(),
    compteActif: text("compte_actif").notNull(),
    dateAcquisition: timestamp("date_acquisition").notNull(),
    valeurAcquisition: integer("valeur_acquisition").notNull(),
    valeurResiduelle: integer("valeur_residuelle").notNull().default(0),
    dureeAnnees: integer("duree_annees").notNull(),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("immobilisation_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const dotationAmortissement = pgTable(
  "dotation_amortissement",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    immobilisationId: text("immobilisation_id")
      .notNull()
      .references(() => immobilisation.id),
    annee: integer("annee").notNull(),
    montant: integer("montant").notNull(),
    journalManuelId: text("journal_manuel_id")
      .notNull()
      .references(() => journalManuel.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("dotation_amortissement_bien_annee_unique").on(table.immobilisationId, table.annee),
    index("dotation_amortissement_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();


/**
 * Budgets (Zoho Books > Comptable > "Budgets", échange du 2026-09-07) — un
 * montant budgété par compte sur une période (pas de ventilation mensuelle,
 * contrairement à Zoho qui permet un budget mois par mois : simplification
 * délibérée, voir docs/crm-roadmap-post-commercialisation.md). Le "réalisé"
 * se calcule à la volée via calculerBalance() sur la même période, jamais
 * stocké ici — toujours à jour, jamais désynchronisé.
 */
export const budget = pgTable(
  "budget",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(),
    dateDebut: timestamp("date_debut").notNull(),
    dateFin: timestamp("date_fin").notNull(),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("budget_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const budgetLigne = pgTable(
  "budget_ligne",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    budgetId: text("budget_id")
      .notNull()
      .references(() => budget.id),
    compteId: text("compte_id")
      .notNull()
      .references(() => compteComptable.id),
    montant: integer("montant").notNull(),
  },
  (table) => [
    uniqueIndex("budget_ligne_budget_compte_unique").on(table.budgetId, table.compteId),
    index("budget_ligne_entreprise_idx").on(table.entrepriseId),
    index("budget_ligne_budget_idx").on(table.budgetId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Documents financiers (inspiré du module "Documents" de Zoho Books,
// échange du 2026-09-06) — distinct de `document` (Palier 3, rattaché à un
// Dossier/Projet, avec classification de sensibilité PIECE_IDENTITE/
// DONNEES_SANTE) : ceux-ci sont des pièces comptables (reçus, factures
// fournisseurs, relevés bancaires) rattachées à une Facture ou un Paiement,
// sans notion de sensibilité. `classeurId` NULL signifie "Boîte de
// réception" (pas encore classé), comme l'Inbox de Zoho Books. Pas
// d'autoscan/OCR ni de forwarding email automatique ici (nécessiteraient un
// fournisseur externe non configuré, voir docs/crm-roadmap-post-
// commercialisation.md) — fournisseurOuVendeur/montant/dateDocument sont
// saisis manuellement, à la place de l'extraction automatique.
export const classeurDocumentFinancier = pgTable(
  "classeur_document_financier",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("classeur_document_financier_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const documentFinancier = pgTable(
  "document_financier",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(),
    // Chemin de l'objet dans Cloudflare R2 — voir src/lib/documents/stockage.ts
    // (helper déjà générique, réutilisé tel quel).
    cleStockage: text("cle_stockage").notNull(),
    typeMime: text("type_mime").notNull(),
    tailleOctets: integer("taille_octets").notNull(),
    classeurId: text("classeur_id").references(() => classeurDocumentFinancier.id),
    factureId: text("facture_id").references(() => facture.id),
    paiementId: text("paiement_id").references(() => paiement.id),
    fournisseurOuVendeur: text("fournisseur_ou_vendeur"),
    montant: integer("montant"), // FCFA entier, voir CLAUDE.md
    dateDocument: timestamp("date_document"),
    televerseParId: text("televerse_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("document_financier_entreprise_idx").on(table.entrepriseId),
    index("document_financier_classeur_idx").on(table.classeurId),
    index("document_financier_facture_idx").on(table.factureId),
    index("document_financier_paiement_idx").on(table.paiementId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Cycle Achats (inspiré de Zoho Books, échange du 2026-09-06 — spécification
// complète "zoho-books-full-spec.md") — miroir du cycle Ventes côté
// fournisseurs. Cette première tranche couvre Fournisseurs + Dépenses (la
// transaction d'achat la plus simple, "hors cycle bill complet" selon la
// doc) ; Bons de commande, Factures fournisseurs, Paiements effectués et
// Avoirs fournisseurs suivent dans une tranche séparée (voir
// docs/crm-roadmap-post-commercialisation.md).
export const fournisseur = pgTable(
  "fournisseur",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(),
    niu: text("niu"), // NIU du fournisseur — utile pour la déductibilité TVA
    telephone: text("telephone").notNull(),
    email: text("email"),
    adresse: text("adresse"),
    notes: text("notes"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("fournisseur_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Saisie rapide d'une dépense — génère systématiquement ses écritures
// comptables (charge + TVA récupérable au débit, trésorerie au crédit),
// même principe que Facture/Paiement au Palier 4
// (src/lib/comptabilite/ecritures.ts). Jamais supprimée une fois créée,
// comme Facture (voir CLAUDE.md) — seule la correction par une nouvelle
// écriture serait envisageable, pas construite ici.
export const depense = pgTable(
  "depense",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    libelle: text("libelle").notNull(),
    compteComptableId: text("compte_comptable_id")
      .notNull()
      .references(() => compteComptable.id), // catégorie de charge (classe 6 du plan SYSCOHADA)
    fournisseurId: text("fournisseur_id").references(() => fournisseur.id),
    montantHT: integer("montant_ht").notNull(),
    montantTVA: integer("montant_tva").notNull().default(0), // TVA récupérable, 0 si non applicable
    montantTTC: integer("montant_ttc").notNull(),
    moyenPaiement: moyenPaiement("moyen_paiement").notNull(),
    // Refacturable à un client (Deal) — "Billable Expense" chez Zoho.
    // Stocké pour ne rien perdre, mais pas encore repris automatiquement
    // dans une ligne de Devis/Facture (voir docs/crm-roadmap-post-
    // commercialisation.md).
    refacturable: boolean("refacturable").notNull().default(false),
    dealId: text("deal_id").references(() => deal.id),
    datePaiement: timestamp("date_paiement").notNull(),
    assigneAId: text("assigne_a_id")
      .notNull()
      .references(() => utilisateur.id),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("depense_entreprise_idx").on(table.entrepriseId),
    index("depense_assigne_idx").on(table.assigneAId),
    index("depense_fournisseur_idx").on(table.fournisseurId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Cycle Achats, deuxième tranche (échange du 2026-09-07) — Facture
// fournisseur (Bill) : contrairement à Dépense, suppose une dette avec
// échéance, pas un paiement immédiat. "numero" est le numéro DU FOURNISSEUR
// (texte libre saisi par l'utilisateur), jamais généré par nous — à
// l'inverse de Facture (client), où le numéro est LE NÔTRE et soumis à une
// numérotation atomique sans trou (voir CLAUDE.md). Une seule catégorie de
// charge par facture (compteComptableId), comme Dépense — pas de compte par
// ligne, faute de catalogue Produits/Tarifs (voir docs/crm-roadmap-post-
// commercialisation.md).
export const statutFactureFournisseur = pgEnum("statut_facture_fournisseur", ["EN_ATTENTE", "PARTIELLEMENT_PAYEE", "PAYEE", "ANNULEE"]);

export const factureFournisseur = pgTable(
  "facture_fournisseur",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    // Dépôt d'où sort (vente) ou où entre (achat) le stock de ce document ; nul = le dépôt principal (priorité 1.3, 2026-11-02).
    depotId: text("depot_id").references(() => depot.id),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    numero: text("numero").notNull(),
    fournisseurId: text("fournisseur_id")
      .notNull()
      .references(() => fournisseur.id),
    compteComptableId: text("compte_comptable_id")
      .notNull()
      .references(() => compteComptable.id),
    statut: statutFactureFournisseur("statut").notNull().default("EN_ATTENTE"),
    dateFacture: timestamp("date_facture").notNull(),
    dateEcheance: timestamp("date_echeance").notNull(),
    montantHT: integer("montant_ht").notNull(),
    montantTVA: integer("montant_tva").notNull().default(0),
    montantTTC: integer("montant_ttc").notNull(),
    assigneAId: text("assigne_a_id")
      .notNull()
      .references(() => utilisateur.id),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("facture_fournisseur_entreprise_idx").on(table.entrepriseId),
    index("facture_fournisseur_fournisseur_idx").on(table.fournisseurId),
    index("facture_fournisseur_assigne_idx").on(table.assigneAId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const ligneFactureFournisseur = pgTable(
  "ligne_facture_fournisseur",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    factureFournisseurId: text("facture_fournisseur_id")
      .notNull()
      .references(() => factureFournisseur.id),
    // Nullable — copié depuis ligne_bon_commande_achat à la conversion, ou
    // choisi directement à la création ; permet le mouvement de stock
    // inverse (échange du 2026-09-07, voir incrementerStockAchat()).
    produitId: text("produit_id").references(() => produit.id),
    designation: text("designation").notNull(),
    quantite: numeric("quantite", { precision: 10, scale: 2, mode: "number" }).notNull(),
    prixUnitaire: integer("prix_unitaire").notNull(),
    tauxTVA: numeric("taux_tva", { precision: 5, scale: 2, mode: "number" }).notNull().default(19.25),
  },
  (table) => [
    index("ligne_facture_fournisseur_entreprise_idx").on(table.entrepriseId),
    index("ligne_facture_fournisseur_facture_idx").on(table.factureFournisseurId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Règlement d'une Facture fournisseur — miroir de `paiement` (côté client),
// toujours pour le montant total en une fois pour l'instant, même
// simplification que marquerFacturePayee() (aucun paiement partiel implémenté
// non plus côté client malgré PARTIELLEMENT_PAYEE déjà dans l'enum).
export const paiementEffectue = pgTable(
  "paiement_effectue",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    factureFournisseurId: text("facture_fournisseur_id")
      .notNull()
      .references(() => factureFournisseur.id),
    montant: integer("montant").notNull(),
    moyenPaiement: moyenPaiement("moyen_paiement").notNull(),
    referenceTransaction: text("reference_transaction"),
    datePaiement: timestamp("date_paiement").notNull().defaultNow(),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("paiement_effectue_entreprise_idx").on(table.entrepriseId),
    index("paiement_effectue_facture_idx").on(table.factureFournisseurId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Cycle Achats, troisième tranche (échange du 2026-09-07) — Bon de commande
// fournisseur (Purchase Order) : un engagement d'achat, pas encore une dette
// comptable — aucune écriture générée à sa création, contrairement à une
// Facture fournisseur (les commandes en cours restent hors bilan tant
// qu'elles ne sont pas facturées, comme chez Zoho Books). NOTRE numéro
// (genererNumeroBonCommandeAchat), contrairement au numéro d'une Facture
// fournisseur qui est celui du fournisseur.
export const statutBonCommandeAchat = pgEnum("statut_bon_commande_achat", ["BROUILLON", "FACTURE", "ANNULE"]);

export const bonCommandeAchat = pgTable(
  "bon_commande_achat",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    // Dépôt d'où sort (vente) ou où entre (achat) le stock de ce document ; nul = le dépôt principal (priorité 1.3, 2026-11-02).
    depotId: text("depot_id").references(() => depot.id),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    numero: text("numero").notNull(),
    fournisseurId: text("fournisseur_id")
      .notNull()
      .references(() => fournisseur.id),
    compteComptableId: text("compte_comptable_id")
      .notNull()
      .references(() => compteComptable.id),
    statut: statutBonCommandeAchat("statut").notNull().default("BROUILLON"),
    dateCommande: timestamp("date_commande").notNull().defaultNow(),
    montantHT: integer("montant_ht").notNull(),
    montantTVA: integer("montant_tva").notNull().default(0),
    montantTTC: integer("montant_ttc").notNull(),
    // Renseigné à la conversion en Facture fournisseur — jamais réutilisé
    // pour une deuxième conversion (voir convertirBonCommandeEnFacture()).
    factureFournisseurId: text("facture_fournisseur_id").references(() => factureFournisseur.id),
    assigneAId: text("assigne_a_id")
      .notNull()
      .references(() => utilisateur.id),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("bon_commande_achat_entreprise_idx").on(table.entrepriseId),
    index("bon_commande_achat_fournisseur_idx").on(table.fournisseurId),
    index("bon_commande_achat_assigne_idx").on(table.assigneAId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const ligneBonCommandeAchat = pgTable(
  "ligne_bon_commande_achat",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    bonCommandeAchatId: text("bon_commande_achat_id")
      .notNull()
      .references(() => bonCommandeAchat.id),
    // Nullable — copié vers ligne_facture_fournisseur à la conversion
    // (échange du 2026-09-07). Un Bon de commande n'affecte jamais le
    // stock lui-même (hors bilan tant que non facturé, voir schema.ts).
    produitId: text("produit_id").references(() => produit.id),
    designation: text("designation").notNull(),
    quantite: numeric("quantite", { precision: 10, scale: 2, mode: "number" }).notNull(),
    prixUnitaire: integer("prix_unitaire").notNull(),
    tauxTVA: numeric("taux_tva", { precision: 5, scale: 2, mode: "number" }).notNull().default(19.25),
  },
  (table) => [
    index("ligne_bon_commande_achat_entreprise_idx").on(table.entrepriseId),
    index("ligne_bon_commande_achat_bc_idx").on(table.bonCommandeAchatId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Avoir fournisseur (Vendor Credit) — miroir exact de avoirFacture (côté
// client) : même simplification assumée (pas de contre-passation des
// écritures d'origine, voir annulerFacture() qui ne le fait pas non plus).
export const avoirFournisseur = pgTable(
  "avoir_fournisseur",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    factureFournisseurId: text("facture_fournisseur_id")
      .notNull()
      .unique()
      .references(() => factureFournisseur.id),
    motif: text("motif").notNull(),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("avoir_fournisseur_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Catalogue Produits/Tarifs (Items chez Zoho Books, échange du 2026-09-07)
// — référentiel partagé Ventes/Achats : une ligne de Devis/Facture peut
// s'y rattacher (prixVente pré-rempli) comme une ligne de Bon de commande/
// Facture fournisseur (prixAchat pré-rempli), sans obligation — le texte
// libre reste toujours possible (produitId nullable sur chaque ligne).
// stockActuel n'est auto-mouvementé que pour les BIEN avec suiviStock actif
// (une vente le diminue, un achat facturé l'augmente, comme documenté dans
// zoho-books-full-spec.md section 5.3) — voir les lignes de Facture/Facture
// fournisseur pour l'intégration réelle du mouvement de stock.
export const typeProduit = pgEnum("type_produit", ["BIEN", "SERVICE"]);

// Famille de variantes (2026-11-02, priorité 3.5) : un modèle vendu en plusieurs tailles, couleurs… Chaque variante est un PRODUIT à part
// entière (son stock, son prix, ses lots) rattaché à la famille ; les devis, factures et achats n'ont donc rien de nouveau à savoir.
export const familleProduit = pgTable(
  "famille_produit",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("famille_produit_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const produit = pgTable(
  "produit",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    type: typeProduit("type").notNull().default("SERVICE"),
    nom: text("nom").notNull(),
    description: text("description"),
    prixVente: integer("prix_vente").notNull().default(0),
    prixAchat: integer("prix_achat").notNull().default(0),
    suiviStock: boolean("suivi_stock").notNull().default(false),
    stockActuel: integer("stock_actuel").notNull().default(0),
    // Seuil d'alerte (2026-11-02) : « prévenez-moi quand il en reste ce nombre ou moins ». Nul = pas d'alerte pour ce produit.
    seuilAlerte: integer("seuil_alerte"),
    // Réapprovisionnement (2026-11-02, priorité 3.1) : stock visé après une commande (nul = le double du seuil) et fournisseur habituel,
    // proposé à la création du bon de commande.
    stockCible: integer("stock_cible"),
    // Lots et dates de péremption (2026-11-02, priorité 3.4) : le stock du produit est découpé en lots (voir `lot_stock`).
    suiviLots: boolean("suivi_lots").notNull().default(false),
    // Numéros de série (2026-11-03, priorité 3.4 suite) : chaque unité a son numéro, suivi de l'entrée à la vente. Exclusif avec le suivi par lots.
    suiviSerie: boolean("suivi_serie").notNull().default(false),
    // Durée de garantie en mois (2026-11-04) : à la vente d'une unité à numéro de série, sa garantie court jusqu'à cette durée plus tard. Nul = aucune.
    dureeGarantieMois: integer("duree_garantie_mois"),
    // Variantes et unités (2026-11-02, priorité 3.5) : la famille et le libellé de la variante (« M / Rouge »), l'unité de base (« pièce »,
    // « kg »). Le stock est toujours compté dans l'unité de base ; les conditionnements (carton de 12) ne servent qu'à saisir et à afficher.
    familleId: text("famille_id").references(() => familleProduit.id),
    variante: text("variante"),
    unite: text("unite"),
    // Code-barres (2026-11-02, priorité 3.6) : lu par une douchette ou la caméra ; unique dans l'entreprise (index partiel).
    codeBarres: text("code_barres"),
    // Kit (2026-11-02, priorité 3.9) : produit composé d'autres produits ; il n'a pas de stock à lui, sa vente sort le stock de ses composants.
    estKit: boolean("est_kit").notNull().default(false),
    // Dernier niveau signalé par email (BAS ou RUPTURE) ; nul tant que le stock est correct. Évite d'alerter chaque jour pour le même produit.
    alerteStockNiveau: text("alerte_stock_niveau"),
    fournisseurHabituelId: text("fournisseur_habituel_id").references(() => fournisseur.id),
    // Coût moyen pondéré par unité (2026-11-02), en FCFA hors taxe : recalculé à chaque achat facturé, base de la valeur du stock.
    // Une vente sort le stock à ce coût sans le modifier. Au démarrage du suivi, il vaut le prix d'achat du produit.
    coutMoyen: integer("cout_moyen").notNull().default(0),
    // Fiche détail Produit (échange du 2026-09-08, comparaison avec la
    // fiche article Zoho Books) — image optionnelle, jamais d'URL publique
    // stockée (même patron que `document` : une clé R2, résolue en URL
    // signée à la demande par src/app/app/produits/[id]/image/route.ts).
    imageCleStockage: text("image_cle_stockage"),
    imageTypeMime: text("image_type_mime"),
    // Image à charger depuis une adresse web (import de produits, 2026-11-13) : téléchargée par chargerImagesEnAttente (garde SSRF, octets
    // vérifiés), puis vidée. `image_source_erreur` garde le motif d'un refus définitif, affiché sur la page Produits.
    imageSourceUrl: text("image_source_url"),
    imageSourceErreur: text("image_source_erreur"),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    // Produit masqué (2026-11-16) : faux = plus proposé dans les nouveaux documents, reste dans la liste. Synchronisé avec la boutique en ligne.
    actif: boolean("actif").notNull().default(true),
    // Dernière modification du nom, de la description, des prix ou de l'état actif — tenue par un déclencheur (migration 0182), jamais à la main.
    modifieLe: timestamp("modifie_le").notNull().defaultNow(),
  },
  (table) => [
    index("produit_entreprise_idx").on(table.entrepriseId),
    index("produit_image_en_attente_idx").on(table.entrepriseId).where(sql`${table.imageSourceUrl} is not null`),
    uniqueIndex("produit_code_barres_unique").on(table.entrepriseId, table.codeBarres).where(sql`${table.codeBarres} is not null`),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Historique du stock (2026-11-02) : chaque variation de `produit.stock_actuel` laisse une ligne, jamais une valeur écrasée sans trace.
// `quantite` est signée (+ entrée, − sortie) et `stock_apres` fige le stock obtenu, pour relire l'historique sans tout rejouer.
// VENTE/ACHAT viennent des documents (documentType + documentId), les autres types des corrections faites à la main.
export const typeMouvementStock = pgEnum("type_mouvement_stock", ["INITIAL", "VENTE", "ACHAT", "AJOUT", "RETRAIT", "INVENTAIRE", "TRANSFERT_SORTIE", "TRANSFERT_ENTREE"]);

// Dépôts (2026-11-02) : boutique, entrepôt… Un seul est « principal » (celui qui reçoit les ventes et achats des documents) ; il existe
// toujours, créé à la demande. `produit.stock_actuel` reste le TOTAL de tous les dépôts : la répartition vit dans `stock_depot`.
export const depot = pgTable(
  "depot",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id, { onDelete: "cascade" }),
    nom: text("nom").notNull(),
    principal: boolean("principal").notNull().default(false),
    actif: boolean("actif").notNull().default(true),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("depot_entreprise_idx").on(table.entrepriseId),
    uniqueIndex("depot_entreprise_nom_unique").on(table.entrepriseId, table.nom),
    uniqueIndex("depot_principal_unique").on(table.entrepriseId).where(sql`${table.principal}`),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const mouvementStock = pgTable(
  "mouvement_stock",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    produitId: text("produit_id")
      .notNull()
      .references(() => produit.id, { onDelete: "cascade" }),
    type: typeMouvementStock("type").notNull(),
    quantite: integer("quantite").notNull(),
    stockApres: integer("stock_apres").notNull(),
    // Motif choisi dans une liste fermée (casse, perte, vol…) pour une correction manuelle ; nul pour une vente ou un achat.
    motif: text("motif"),
    note: text("note"),
    documentType: text("document_type"),
    documentId: text("document_id"),
    // Nul quand le mouvement vient d'une tâche automatique (facture récurrente générée par le worker).
    creeParId: text("cree_par_id").references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    // Dépôt concerné ; nul pour l'historique d'avant les dépôts (il portait sur le dépôt principal).
    depotId: text("depot_id").references(() => depot.id),
    // Coût moyen pondéré du produit juste après ce mouvement (2026-11-02, priorité 2.6) : rempli par un déclencheur de la base à chaque
    // insertion, pour valoriser le stock à une date passée.
    coutMoyenApres: integer("cout_moyen_apres"),
    // Coût unitaire des unités ENTRÉES par ce mouvement (achat facturé avec un prix) : les « couches » de la valorisation FIFO. Nul pour les
    // autres mouvements et l'historique d'avant 3.8 (on retombe alors sur le coût moyen d'alors).
    coutUnitaire: integer("cout_unitaire"),
  },
  (table) => [
    index("mouvement_stock_entreprise_idx").on(table.entrepriseId),
    index("mouvement_stock_produit_date_idx").on(table.produitId, table.creeLe),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Connexions automatiques à une boutique en ligne (2026-11-12) : Vertex One va CHERCHER les commandes du site et lui ENVOIE le stock, sans
// développeur (le client copie 2 ou 3 codes depuis son site). `type` : WOOCOMMERCE (automatique) ou FICHIER (échange de fichiers, aucun
// identifiant). Les identifiants du site (adresse, clés) sont chiffrés (AES-256-GCM) dans `config_chiffree` : jamais en clair en base, jamais
// renvoyés au navigateur. `curseur` mémorise où l'on s'est arrêté (dernier numéro de commande lu) ; `derniere_erreur` est un message simple
// affiché à l'Administrateur (« vos clés sont refusées… »), vide quand tout va bien.
export const connexionBoutique = pgTable(
  "connexion_boutique",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    type: text("type").notNull(), // WOOCOMMERCE | FICHIER
    nom: text("nom").notNull(),
    depotId: text("depot_id").references(() => depot.id, { onDelete: "set null" }),
    configChiffree: text("config_chiffree"),
    statut: text("statut").notNull().default("ACTIVE"), // ACTIVE | ERREUR
    derniereErreur: text("derniere_erreur"),
    dernierCycleLe: timestamp("dernier_cycle_le"),
    curseur: text("curseur"),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    archiveeLe: timestamp("archivee_le"),
  },
  (table) => [
    index("connexion_boutique_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Dernier stock envoyé au site pour chaque produit : on ne renvoie que ce qui a changé (un site avec 500 produits n'est pas rappelé 500 fois
// toutes les 5 minutes).
export const stockPousse = pgTable(
  "stock_pousse",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    connexionId: text("connexion_id")
      .notNull()
      .references(() => connexionBoutique.id, { onDelete: "cascade" }),
    produitId: text("produit_id")
      .notNull()
      .references(() => produit.id, { onDelete: "cascade" }),
    quantite: integer("quantite").notNull(),
    misAJourLe: timestamp("mis_a_jour_le").notNull().defaultNow(),
  },
  (table) => [
    index("stock_pousse_entreprise_idx").on(table.entrepriseId),
    uniqueIndex("stock_pousse_connexion_produit_unique").on(table.connexionId, table.produitId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Commandes d'une boutique en ligne connectée (2026-11-12) : chaque commande que le site déclare à Vertex One fait sortir le stock et laisse
// ici une ligne — c'est elle qui rend l'envoi idempotent (même clé + même référence = jamais deux sorties de stock), qui permet de l'annuler
// (les mouvements portent `document_type = 'COMMANDE_SITE'` et son id) et qui alimente l'écran « codes du site non reconnus ». `lignes`
// garde le résultat de chaque ligne : « ok », « inconnu » (aucun produit n'a ce code-barres) ou « non_suivi » (produit sans suivi de stock).
// La clé peut être supprimée plus tard : `cle_id` devient nul, `source` (nom de la connexion) reste lisible.
export const commandeSite = pgTable(
  "commande_site",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    cleId: text("cle_id").references(() => cleApiEntreprise.id, { onDelete: "set null" }),
    // Commande venue d'une connexion automatique (WooCommerce…) ou d'un import de fichier : exclusif avec `cle_id`.
    connexionId: text("connexion_id").references(() => connexionBoutique.id, { onDelete: "set null" }),
    source: text("source").notNull(),
    reference: text("reference").notNull(),
    statut: text("statut").notNull().default("ENREGISTREE"), // ENREGISTREE | ANNULEE
    lignes: json("lignes").$type<{ code: string; quantite: number; statut: "ok" | "inconnu" | "non_suivi"; produitId?: string; nom?: string }[]>().notNull(),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    annuleeLe: timestamp("annulee_le"),
  },
  (table) => [
    index("commande_site_entreprise_idx").on(table.entrepriseId, table.creeLe),
    uniqueIndex("commande_site_cle_reference_unique").on(table.cleId, table.reference),
    uniqueIndex("commande_site_connexion_reference_unique").on(table.connexionId, table.reference),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Lots d'un produit (2026-11-02, priorité 3.4) : un numéro de lot et, au choix, une date de péremption. Les lots DÉCOUPENT le stock du
// produit, ils ne forment pas un second stock : leur somme ne dépasse jamais `produit.stock_actuel` (le reste est du stock « sans lot »).
// Une vente sort d'abord les lots qui se périment le plus tôt (FEFO).
export const lotStock = pgTable(
  "lot_stock",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    produitId: text("produit_id")
      .notNull()
      .references(() => produit.id, { onDelete: "cascade" }),
    numeroLot: text("numero_lot").notNull(),
    datePeremption: date("date_peremption", { mode: "string" }),
    quantite: integer("quantite").notNull().default(0),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("lot_stock_produit_numero_unique").on(table.produitId, table.numeroLot),
    index("lot_stock_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Conditionnement d'un produit (2026-11-02, priorité 3.5) : « carton » = 12 unités de base. Jamais un second stock : une saisie en cartons est
// convertie en unités de base, et l'affichage décompose le stock (« 2 cartons et 3 pièces »).
export const conditionnementProduit = pgTable(
  "conditionnement_produit",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    produitId: text("produit_id")
      .notNull()
      .references(() => produit.id, { onDelete: "cascade" }),
    nom: text("nom").notNull(),
    quantiteBase: integer("quantite_base").notNull(),
  },
  (table) => [
    uniqueIndex("conditionnement_produit_nom_unique").on(table.produitId, table.nom),
    index("conditionnement_produit_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Composition d'un kit (2026-11-02, priorité 3.9) : « le coffret cadeau = 2 savons + 1 huile ». Les composants sont des biens suivis en
// stock, jamais des kits (un seul niveau). Le kit disparaît des mouvements de stock : ce sont ses composants qui sortent.
export const composantKit = pgTable(
  "composant_kit",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    kitId: text("kit_id")
      .notNull()
      .references(() => produit.id, { onDelete: "cascade" }),
    composantId: text("composant_id")
      .notNull()
      .references(() => produit.id),
    quantite: integer("quantite").notNull(),
  },
  (table) => [
    uniqueIndex("composant_kit_unique").on(table.kitId, table.composantId),
    index("composant_kit_entreprise_idx").on(table.entrepriseId),
    index("composant_kit_composant_idx").on(table.composantId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Inventaire par sessions (2026-11-02, priorité 3.3) : un comptage préparé en brouillon, partagé entre plusieurs personnes, corrigé le stock
// seulement à la validation par un responsable. `quantite_theorique` fige le stock du dépôt AU MOMENT du comptage : à la validation, on
// corrige l'écart constaté à ce moment-là, pas celui d'après des ventes survenues entre-temps.
export const statutInventaireSession = pgEnum("statut_inventaire_session", ["OUVERT", "VALIDE", "ANNULE"]);

export const inventaireSession = pgTable(
  "inventaire_session",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(),
    depotId: text("depot_id")
      .notNull()
      .references(() => depot.id),
    statut: statutInventaireSession("statut").notNull().default("OUVERT"),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    termineParId: text("termine_par_id").references(() => utilisateur.id),
    termineLe: timestamp("termine_le"),
    nombreCorriges: integer("nombre_corriges"),
  },
  (table) => [
    index("inventaire_session_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const inventaireComptage = pgTable(
  "inventaire_comptage",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    sessionId: text("session_id")
      .notNull()
      .references(() => inventaireSession.id, { onDelete: "cascade" }),
    produitId: text("produit_id")
      .notNull()
      .references(() => produit.id, { onDelete: "cascade" }),
    quantiteComptee: integer("quantite_comptee").notNull(),
    quantiteTheorique: integer("quantite_theorique").notNull(),
    comptePar: text("compte_par")
      .notNull()
      .references(() => utilisateur.id),
    compteLe: timestamp("compte_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("inventaire_comptage_session_produit_unique").on(table.sessionId, table.produitId),
    index("inventaire_comptage_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Quantité d'un produit dans un dépôt (2026-11-02). La somme des quantités d'un produit égale `produit.stock_actuel` ; tout écart
// (ancien code, import) est résorbé sur le dépôt principal à la lecture (voir src/lib/produits/depots.ts).
export const stockDepot = pgTable(
  "stock_depot",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    produitId: text("produit_id")
      .notNull()
      .references(() => produit.id, { onDelete: "cascade" }),
    depotId: text("depot_id")
      .notNull()
      .references(() => depot.id),
    quantite: integer("quantite").notNull().default(0),
  },
  (table) => [
    index("stock_depot_entreprise_idx").on(table.entrepriseId),
    uniqueIndex("stock_depot_produit_depot_unique").on(table.produitId, table.depotId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Promesse de paiement (2026-10-28) : un client annonce qu'il réglera une facture à une date donnée (au téléphone, sur WhatsApp,
// ou lui-même depuis la page publique de la facture). Tant qu'elle court (EN_COURS), la relance automatique de cette facture est
// suspendue ; elle devient TENUE dès que les règlements couvrent le montant promis, NON_TENUE si la date (plus un jour de grâce)
// passe sans paiement (les relances reprennent et l'auteur est alerté), ANNULEE si elle est retirée ou remplacée par une autre.
// Une seule promesse en cours par facture (index unique partiel), l'historique des anciennes reste.
export const statutPromessePaiement = pgEnum("statut_promesse_paiement", ["EN_COURS", "TENUE", "NON_TENUE", "ANNULEE"]);

export const promessePaiement = pgTable(
  "promesse_paiement",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    factureId: text("facture_id")
      .notNull()
      .references(() => facture.id),
    // Copié de la facture au moment de la promesse : l'historique du contact peut la retrouver sans jointure.
    contactId: text("contact_id").references(() => contact.id),
    // Jour (sans heure) auquel le client dit qu'il paiera, au format AAAA-MM-JJ.
    datePromise: date("date_promise", { mode: "string" }).notNull(),
    montant: integer("montant").notNull(),
    // « appel », « whatsapp », « rendez-vous », « autre » (saisi par l'équipe) ou « client » (déclaré sur la page publique).
    canal: text("canal").notNull(),
    // « EQUIPE » ou « CLIENT » : qui a enregistré la promesse.
    source: text("source").notNull().default("EQUIPE"),
    note: text("note"),
    statut: statutPromessePaiement("statut").notNull().default("EN_COURS"),
    // Nul quand c'est le client qui l'a déclarée lui-même.
    creeParId: text("cree_par_id").references(() => utilisateur.id),
    // Adresse IP de la déclaration du client (lue côté serveur), nulle pour une promesse saisie par l'équipe.
    clientIp: text("client_ip"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    resolueLe: timestamp("resolue_le"),
    // Posé quand l'alerte « promesse non tenue » a été envoyée : jamais deux fois.
    alerteLe: timestamp("alerte_le"),
  },
  (table) => [
    index("promesse_paiement_entreprise_idx").on(table.entrepriseId),
    index("promesse_paiement_facture_idx").on(table.factureId),
    index("promesse_paiement_statut_date_idx").on(table.statut, table.datePromise),
    uniqueIndex("promesse_paiement_en_cours_unique").on(table.factureId).where(sql`${table.statut} = 'EN_COURS'`),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Palier 5 — voir docs/palier-5-ressources-humaines-specification-technique.md
export const typeConge = pgEnum("type_conge", ["CONGE_PAYE", "MALADIE", "SANS_SOLDE", "AUTRE"]);
export const statutDemandeConge = pgEnum("statut_demande_conge", ["EN_ATTENTE", "APPROUVEE", "REFUSEE"]);
export const statutPointage = pgEnum("statut_pointage", ["PRESENT", "ABSENT", "RETARD", "CONGE"]);
export const typePolitiqueConge = pgEnum("type_politique_conge", ["FIXE", "ANCIENNETE"]);

// Politiques de congés (échange du 2026-09-08, comparaison avec Zoho People
// — "Fixed entitlement"/"Experience-based entitlement") : chaque politique
// définit un droit annuel, optionnellement majoré par palier d'ancienneté.
// Jamais de créditation automatique planifiée dans cette tranche — un
// Administrateur calcule le droit (calculerDroitAnnuelConge()) et clique
// "Créditer" explicitement (crediterSoldeSelonPolitique()), plus sûr qu'une
// tâche planifiée tant qu'aucune vraie donnée n'en dépend (risque de double
// créditation, de prorata à la première année, de politique changée en
// cours d'année).
export const politiqueConge = pgTable(
  "politique_conge",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(),
    type: typePolitiqueConge("type").notNull(),
    // Droit annuel de base — pour FIXE, c'est le droit complet ; pour
    // ANCIENNETE, la base avant les majorations des paliers ci-dessous.
    joursBaseParAn: integer("jours_base_par_an").notNull(),
    actif: boolean("actif").notNull().default(true),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("politique_conge_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Paliers d'ancienneté (uniquement pour une politique de type ANCIENNETE) —
// chaque palier atteint AJOUTE ses joursSupplementaires au droit de base,
// cumulatif entre paliers (jamais un remplacement) : voir
// src/lib/rh/politique-conge.ts, calculerDroitAnnuelConge().
export const politiqueCongePalier = pgTable(
  "politique_conge_palier",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    politiqueCongeId: text("politique_conge_id")
      .notNull()
      .references(() => politiqueConge.id, { onDelete: "cascade" }),
    anneesAncienneteMin: integer("annees_anciennete_min").notNull(),
    joursSupplementaires: integer("jours_supplementaires").notNull(),
  },
  (table) => [
    index("politique_conge_palier_entreprise_idx").on(table.entrepriseId),
    index("politique_conge_palier_politique_idx").on(table.politiqueCongeId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// entrepriseId ajouté (absent du sketch initial, qui ne portait que
// dossierRHId) — même raisonnement que Contrat/EcritureComptable au Palier 4 :
// une politique RLS directe plutôt qu'une sous-requête vers DossierRH à
// chaque lecture.
export const demandeConge = pgTable(
  "demande_conge",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    dossierRHId: text("dossier_rh_id")
      .notNull()
      .references(() => dossierRH.id),
    type: typeConge("type").notNull(),
    dateDebut: timestamp("date_debut").notNull(),
    dateFin: timestamp("date_fin").notNull(),
    nombreJours: numeric("nombre_jours", { precision: 5, scale: 1, mode: "number" }).notNull(),
    statut: statutDemandeConge("statut").notNull().default("EN_ATTENTE"),
    approuveParId: text("approuve_par_id").references(() => utilisateur.id),
    // Donnée de santé au sens de la loi camerounaise de protection des
    // données personnelles quand type = MALADIE (docs/palier-5-*, section 7)
    // — même restriction de champ que le salaire, voir src/lib/rh/acces.ts.
    motif: text("motif"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("demande_conge_entreprise_idx").on(table.entrepriseId),
    index("demande_conge_dossier_rh_idx").on(table.dossierRHId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Shifts (échange du 2026-09-12, comparaison avec Zoho People — "Shift
// Management") : volontairement simplifié par rapport à Zoho (pas de marge
// avant/après distincte, pas d'heures de présence obligatoire, pas de
// rotation automatique planifiée, pas d'indemnité de shift) — un nom, une
// plage horaire, et une tolérance unique en minutes avant de marquer un
// retard. Donne enfin un usage réel au statut RETARD de `pointage`, prévu
// dès le Palier 5 mais jamais calculé jusqu'ici (toujours PRESENT).
// Gestion réservée à l'Administrateur, même niveau que politiqueConge.
export const shift = pgTable(
  "shift",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(),
    heureDebut: time("heure_debut").notNull(),
    heureFin: time("heure_fin").notNull(),
    toleranceMinutes: integer("tolerance_minutes").notNull().default(0),
    actif: boolean("actif").notNull().default(true),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("shift_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const pointage = pgTable(
  "pointage",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    dossierRHId: text("dossier_rh_id")
      .notNull()
      .references(() => dossierRH.id),
    date: timestamp("date").notNull(), // horodatage à minuit, une ligne par jour — voir uniqueIndex ci-dessous
    heureArrivee: timestamp("heure_arrivee"),
    heureDepart: timestamp("heure_depart"),
    statut: statutPointage("statut").notNull().default("PRESENT"),
    // Fiche de présence (2026-10-27) : remarque du gérant (justification d'une absence, d'un retard…) et qui a saisi la ligne, quand — absents quand
    // l'employé a pointé lui-même (boutons « Je suis arrivé / parti »).
    remarque: text("remarque"),
    saisiParId: text("saisi_par_id").references(() => utilisateur.id),
    saisiLe: timestamp("saisi_le"),
  },
  (table) => [
    index("pointage_entreprise_idx").on(table.entrepriseId),
    uniqueIndex("pointage_dossier_rh_date_unique").on(table.dossierRHId, table.date),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Fiches de présence (2026-10-27) — entreprises du groupe dont les employés sont JOINTS à la fiche de présence de cette entreprise (`entrepriseId`,
 * la propriétaire de la fiche). Choisies par l'Administrateur de la propriétaire ; n'agissent que si l'entreprise partenaire a elle aussi activé
 * `presencesPartageesGroupe` et appartient au même groupe (revérifié à chaque usage dans src/lib/rh/presences.ts). La RLS reste strictement par entreprise.
 */
export const jonctionPresence = pgTable(
  "jonction_presence",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    partenaireId: text("partenaire_id")
      .notNull()
      .references(() => entreprise.id),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("jonction_presence_unique").on(table.entrepriseId, table.partenaireId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/** Fiche de présence d'un jour VALIDÉE par son gérant : plus modifiable, sauf par l'Administrateur qui peut la rouvrir. Une ligne par entreprise et par jour. */
export const validationPresence = pgTable(
  "validation_presence",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    date: timestamp("date").notNull(), // minuit, comme pointage.date
    valideeParId: text("validee_par_id")
      .notNull()
      .references(() => utilisateur.id),
    valideeLe: timestamp("validee_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("validation_presence_jour_unique").on(table.entrepriseId, table.date),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const statutRegularisation = pgEnum("statut_regularisation", ["EN_ATTENTE", "APPROUVEE", "REFUSEE"]);

// Régularisation de pointage (échange du 2026-09-12, comparaison avec Zoho
// People — "Regularization") : une correction demandée pour un jour donné,
// jamais une modification directe de `pointage` par l'employé lui-même —
// même workflow demande/approbation que demandeConge. L'approbation
// applique la correction sur `pointage` (voir
// src/lib/rh/regularisation.ts, approuverRegularisation()) — jamais avant.
export const regularisationPointage = pgTable(
  "regularisation_pointage",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    dossierRHId: text("dossier_rh_id")
      .notNull()
      .references(() => dossierRH.id),
    // Horodatage à minuit — même convention que pointage.date, pour
    // correspondre directement à la ligne visée par la correction.
    date: timestamp("date").notNull(),
    heureArriveeProposee: timestamp("heure_arrivee_proposee"),
    heureDepartProposee: timestamp("heure_depart_proposee"),
    motif: text("motif").notNull(),
    statut: statutRegularisation("statut").notNull().default("EN_ATTENTE"),
    approuveParId: text("approuve_par_id").references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("regularisation_pointage_entreprise_idx").on(table.entrepriseId),
    index("regularisation_pointage_dossier_rh_idx").on(table.dossierRHId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const evaluation = pgTable(
  "evaluation",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    dossierRHId: text("dossier_rh_id")
      .notNull()
      .references(() => dossierRH.id),
    evaluateurId: text("evaluateur_id")
      .notNull()
      .references(() => utilisateur.id),
    periode: text("periode").notNull(), // ex: "2026-S1" — texte libre, pas une notation structurée (docs/palier-5-*, section 9)
    commentaire: text("commentaire"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("evaluation_entreprise_idx").on(table.entrepriseId),
    index("evaluation_dossier_rh_idx").on(table.dossierRHId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Historique des révisions de salaire (échange du 2026-09-08, comparaison
// avec Zoho People — "Salary Revision History") : chaque changement de
// dossierRH.salaireBase crée une ligne ici plutôt que d'écraser silencieusement
// l'ancienne valeur — voir src/lib/actions/revision-salaire.ts, seul chemin
// autorisé à modifier salaireBase désormais (retiré de modifierDossierRH()).
// ancienSalaire est NULL pour la toute première fixation d'un salaire.
// Aucun calcul de paie ici (règle non négociable, voir CLAUDE.md) — une
// trace pure de qui a changé quoi, quand, et pourquoi.
export const revisionSalaire = pgTable(
  "revision_salaire",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    dossierRHId: text("dossier_rh_id")
      .notNull()
      .references(() => dossierRH.id),
    ancienSalaire: integer("ancien_salaire"),
    nouveauSalaire: integer("nouveau_salaire").notNull(),
    motif: text("motif"),
    effectueParId: text("effectue_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("revision_salaire_entreprise_idx").on(table.entrepriseId),
    index("revision_salaire_dossier_rh_idx").on(table.dossierRHId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const typeDepart = pgEnum("type_depart", ["DEMISSION", "LICENCIEMENT", "FIN_CONTRAT", "AUTRE"]);
export const statutDepart = pgEnum("statut_depart", ["EN_ATTENTE", "APPROUVEE", "REFUSEE", "CLOTUREE"]);

// Offboarding (échange du 2026-09-08, comparaison avec Zoho People —
// "Offboarding Service") : une seule demande active par dossierRH à la
// fois en pratique (non contraint en base, l'action creerDemandeDepart()
// vérifie qu'aucune demande EN_ATTENTE/APPROUVEE n'existe déjà). Toujours
// initiée par l'employé lui-même dans cette tranche (même choix que
// demandeConge — jamais un Manager/Admin au nom d'un tiers, contrairement
// à Zoho qui l'autorise ; à reconsidérer si un vrai besoin apparaît).
// entretienSortie reste en texte libre (même philosophie que
// evaluation.commentaire) — jamais un questionnaire structuré.
export const demandeDepart = pgTable(
  "demande_depart",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    dossierRHId: text("dossier_rh_id")
      .notNull()
      .references(() => dossierRH.id),
    type: typeDepart("type").notNull(),
    dateDepartSouhaitee: timestamp("date_depart_souhaitee").notNull(),
    motif: text("motif"),
    statut: statutDepart("statut").notNull().default("EN_ATTENTE"),
    dateDepartConfirmee: timestamp("date_depart_confirmee"),
    entretienSortie: text("entretien_sortie"),
    approuveParId: text("approuve_par_id").references(() => utilisateur.id),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("demande_depart_entreprise_idx").on(table.entrepriseId),
    index("demande_depart_dossier_rh_idx").on(table.dossierRHId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Clôtures (Zoho : "Clearances") — items ad hoc saisis par qui traite la
// demande, pas de modèle réutilisable dans cette tranche (contrairement aux
// "Clearance Forms" de Zoho) : rester simple tant qu'aucune entreprise
// cliente n'a demandé à réutiliser toujours la même liste. Le responsable
// désigné peut valider SA clôture même sans droit RH général — même
// principe que le pointage, toujours pour soi-même.
export const clearanceDepart = pgTable(
  "clearance_depart",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    demandeDepartId: text("demande_depart_id")
      .notNull()
      .references(() => demandeDepart.id, { onDelete: "cascade" }),
    libelle: text("libelle").notNull(),
    responsableId: text("responsable_id")
      .notNull()
      .references(() => utilisateur.id),
    complete: boolean("complete").notNull().default(false),
    completeLe: timestamp("complete_le"),
  },
  (table) => [
    index("clearance_depart_entreprise_idx").on(table.entrepriseId),
    index("clearance_depart_demande_idx").on(table.demandeDepartId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Fichiers RH (échange du 2026-09-08, comparaison avec Zoho People —
// "Employee Files") : contrairement au Document général (Palier 3, table
// `document`, rattaché à un Dossier/Projet CRM et visible selon la portée
// normale de l'équipe), TOUT fichier ici est par nature une pièce RH —
// jamais de catégorie "générale" partagée avec l'équipe. La visibilité est
// donc uniforme (Admin ou l'intéressé, peutVoirSalaire()), pas
// catégorie-par-catégorie comme pour `document` — inutile de dupliquer
// categorieDocument ici.
export const documentRH = pgTable(
  "document_rh",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    dossierRHId: text("dossier_rh_id")
      .notNull()
      .references(() => dossierRH.id),
    nom: text("nom").notNull(),
    // Chemin de l'objet dans Cloudflare R2 — voir src/lib/documents/stockage.ts.
    cleStockage: text("cle_stockage").notNull(),
    typeMime: text("type_mime").notNull(),
    tailleOctets: integer("taille_octets").notNull(),
    televerseParId: text("televerse_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("document_rh_entreprise_idx").on(table.entrepriseId),
    index("document_rh_dossier_rh_idx").on(table.dossierRHId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const statutSondage = pgEnum("statut_sondage", ["BROUILLON", "OUVERT", "FERME"]);
export const typeQuestionSondage = pgEnum("type_question_sondage", ["NPS", "ETOILES", "TEXTE"]);

// Sondages d'engagement (échange du 2026-09-08, comparaison avec Zoho
// People — eNPS/Pulse/Engagement Survey réunis en un seul modèle simple,
// plutôt que trois systèmes séparés). Gestion réservée à l'Administrateur
// (décision structurante, même niveau que politiqueConge) — pas de portée
// EQUIPE ici, un sondage est par nature à l'échelle de l'entreprise.
export const sondage = pgTable(
  "sondage",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    titre: text("titre").notNull(),
    statut: statutSondage("statut").notNull().default("BROUILLON"),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("sondage_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const sondageQuestion = pgTable(
  "sondage_question",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    sondageId: text("sondage_id")
      .notNull()
      .references(() => sondage.id, { onDelete: "cascade" }),
    ordre: integer("ordre").notNull(),
    libelle: text("libelle").notNull(),
    // NPS : 0-10 ("recommanderiez-vous...", score eNPS calculé à l'affichage).
    // ETOILES : 1-5. TEXTE : réponse libre, jamais agrégée.
    type: typeQuestionSondage("type").notNull(),
  },
  (table) => [
    index("sondage_question_entreprise_idx").on(table.entrepriseId),
    index("sondage_question_sondage_idx").on(table.sondageId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Réponses véritablement anonymes : aucune colonne ne relie une ligne à un
// utilisateur, ni ici ni ailleurs — structurellement impossible de
// retrouver qui a répondu quoi, pas seulement caché côté interface. Voir
// sondageParticipation ci-dessous pour le suivi (séparé, sans lien) de qui
// a déjà répondu.
export const sondageReponse = pgTable(
  "sondage_reponse",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    sondageId: text("sondage_id")
      .notNull()
      .references(() => sondage.id, { onDelete: "cascade" }),
    questionId: text("question_id")
      .notNull()
      .references(() => sondageQuestion.id, { onDelete: "cascade" }),
    // Texte y compris pour NPS/ETOILES (converti au moment de l'agrégation,
    // src/lib/rh/sondage.ts) — évite une colonne numérique par type de
    // question pour une seule table à trois usages.
    valeur: text("valeur").notNull(),
  },
  (table) => [
    index("sondage_reponse_entreprise_idx").on(table.entrepriseId),
    index("sondage_reponse_sondage_idx").on(table.sondageId),
    index("sondage_reponse_question_idx").on(table.questionId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Table séparée et sans lien vers sondageReponse (même transaction, mais
// aucune FK ni id partagé) — prouve seulement qu'un employé a participé
// (empêche une deuxième soumission, permet d'afficher un taux de
// participation), jamais quelle réponse est la sienne.
export const sondageParticipation = pgTable(
  "sondage_participation",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    sondageId: text("sondage_id")
      .notNull()
      .references(() => sondage.id, { onDelete: "cascade" }),
    utilisateurId: text("utilisateur_id")
      .notNull()
      .references(() => utilisateur.id),
    reponduLe: timestamp("repondu_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("sondage_participation_sondage_utilisateur_unique").on(table.sondageId, table.utilisateurId),
    index("sondage_participation_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const statutTicketRH = pgEnum("statut_ticket_rh", ["OUVERT", "EN_COURS", "RESOLU", "FERME"]);

// Assistance RH interne (échange du 2026-09-08, comparaison avec Zoho
// People — "HR Help Desk") : catégories, chacune avec un agent par défaut.
// Gestion des catégories réservée à l'Administrateur (décision structurante,
// même niveau que politiqueConge/sondage).
export const categorieTicketRH = pgTable(
  "categorie_ticket_rh",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(),
    agentId: text("agent_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("categorie_ticket_rh_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Visibilité : le demandeur, l'agent assigné, ou l'Administrateur — jamais
// la portée RH normale d'un Manager (un ticket peut être assigné à
// n'importe quel agent désigné, pas nécessairement le manager de l'équipe),
// même principe que clearanceDepart (le responsable désigné agit sur son
// propre item, indépendamment de la portée générale).
export const ticketRH = pgTable(
  "ticket_rh",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    categorieId: text("categorie_id")
      .notNull()
      .references(() => categorieTicketRH.id),
    demandeurId: text("demandeur_id")
      .notNull()
      .references(() => utilisateur.id),
    titre: text("titre").notNull(),
    description: text("description"),
    statut: statutTicketRH("statut").notNull().default("OUVERT"),
    // Hérité de categorieTicketRH.agentId à la création, réassignable
    // ensuite — jamais NULL en pratique mais nullable au cas où l'agent de
    // la catégorie serait retiré de l'entreprise plus tard.
    assigneAId: text("assigne_a_id").references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    resoluLe: timestamp("resolu_le"),
  },
  (table) => [
    index("ticket_rh_entreprise_idx").on(table.entrepriseId),
    index("ticket_rh_categorie_idx").on(table.categorieId),
    index("ticket_rh_demandeur_idx").on(table.demandeurId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Fil de discussion d'un ticket — même forme que `commentaire` (Palier 2)
// mais dédié à ticketRH plutôt que polymorphe, un seul type de parent ici.
export const messageTicketRH = pgTable(
  "message_ticket_rh",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    ticketId: text("ticket_id")
      .notNull()
      .references(() => ticketRH.id, { onDelete: "cascade" }),
    auteurId: text("auteur_id")
      .notNull()
      .references(() => utilisateur.id),
    contenu: text("contenu").notNull(),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("message_ticket_rh_entreprise_idx").on(table.entrepriseId),
    index("message_ticket_rh_ticket_idx").on(table.ticketId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Palier 6 — voir docs/palier-6-marketing-communication-specification-technique.md.
// Construit ici : Campagnes (section 2), automatisations de relance (même
// section, ajoutées à la tâche planifiée existante), Page d'atterrissage
// (section 3), lien de visioconférence (section 4, aucune table dédiée —
// voir src/lib/marketing/visio.ts). Volontairement NON construits, comme le
// document lui-même le recommande explicitement : la facturation
// d'abonnements récurrents (section 5, "à ne construire que si un client
// pilote a explicitement ce profil d'activité") et Social (section 6, "à ne
// pas construire... sauf demande explicite et concrète d'un client").
export const canalCampagne = pgEnum("canal_campagne", ["EMAIL", "WHATSAPP"]);
export const statutCampagne = pgEnum("statut_campagne", ["BROUILLON", "ENVOYEE"]);

export const campagne = pgTable(
  "campagne",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(),
    canal: canalCampagne("canal").notNull(),
    contenu: text("contenu").notNull(),
    // Critère simple volontairement non structuré en colonnes dédiées — voir
    // docs/palier-6-*, section 2 : "pas un constructeur de requêtes complexe
    // façon Creator". Résolu par src/lib/marketing/segments.ts.
    segment: json("segment").notNull().$type<{ statut?: string; sansProjetDepuisJours?: number }>(),
    statut: statutCampagne("statut").notNull().default("BROUILLON"),
    envoyeeLe: timestamp("envoyee_le"),
    // Bilan de l'envoi (2026-12-13) : à qui la campagne était destinée, combien de messages sont partis, combien de contacts ont été ignorés parce
    // qu'ils s'étaient désinscrits ou n'avaient pas d'adresse. Nuls pour une campagne envoyée avant ce suivi.
    nbCibles: integer("nb_cibles"),
    nbEnvoyes: integer("nb_envoyes"),
    nbIgnoresDesinscrits: integer("nb_ignores_desinscrits"),
    nbSansAdresse: integer("nb_sans_adresse"),
    // « Seulement ceux qui ont donné leur accord » (2026-12-14) : écarte les contacts dont l'accord est inconnu.
    consentementRequis: boolean("consentement_requis").notNull().default(false),
    nbSansAccord: integer("nb_sans_accord"),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("campagne_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Lecture publique quand publiee = true, même sans session active — la page
// /p/[slug] (docs/palier-6-*, section 3) est servie à des visiteurs anonymes,
// jamais connectés. Contrairement à invitation/signataire, la permissivité
// ne dépend pas seulement de l'absence de session : une page non publiée
// reste invisible même sans session (brouillon en cours d'édition).
export const pageAtterrissage = pgTable(
  "page_atterrissage",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    slug: text("slug").notNull().unique(),
    titre: text("titre").notNull(),
    texte: text("texte").notNull(),
    imageUrl: text("image_url"),
    texteBouton: text("texte_bouton").notNull().default("Nous contacter"),
    publiee: boolean("publiee").notNull().default(false),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("page_atterrissage_entreprise_idx").on(table.entrepriseId),
    pgPolicy("lecture_publique_ou_entreprise", {
      for: "select",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true) OR (${table.publiee} = true AND nullif(current_setting('app.entreprise_id', true), '') IS NULL)`,
    }),
    pgPolicy("ecriture_entreprise", {
      for: "insert",
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("modification_entreprise", {
      for: "update",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("suppression_entreprise", {
      for: "delete",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// One Form (2026-09-17) — constructeur de formulaires façon Zoho Forms,
// module complémentaire à la carte comme Marketing/Réservations (voir
// addon "ONE_FORM", src/lib/plans.ts). Logique conditionnelle, multi-pages
// et paiement intégré volontairement hors scope V1. Champ FICHIER ajouté le
// 2026-09-19 (migration 0096) : le fichier vit sur R2, sa référence (clé,
// nom, taille) est un JSON dans valeurChampReponse.valeur, et les types
// acceptés sont des catégories stockées dans champFormulaire.options — voir
// src/lib/one-form/fichiers.ts.
export const typeChampFormulaire = pgEnum("type_champ_formulaire", [
  "TEXTE_COURT",
  "TEXTE_LONG",
  "EMAIL",
  "TELEPHONE",
  "NOMBRE",
  "DATE",
  "CHOIX_UNIQUE",
  "CHOIX_MULTIPLE",
  "LISTE_DEROULANTE",
  "FICHIER",
]);

/**
 * Même patron exact que `pageAtterrissage` ci-dessus pour la RLS : écriture
 * toujours strictement scopée à l'entreprise, lecture permissive
 * uniquement quand `publie = true` ET qu'aucune session n'est active
 * (`nullif(current_setting('app.entreprise_id', true), '') IS NULL` —
 * jamais `IS NULL` seul, voir CLAUDE.md) — c'est ce qui permet à la page
 * publique /formulaire/[slug] de lire ce formulaire sans authentification.
 */
export const formulaire = pgTable(
  "formulaire",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    titre: text("titre").notNull(),
    description: text("description"),
    slug: text("slug").notNull().unique(),
    publie: boolean("publie").notNull().default(false),
    messageConfirmation: text("message_confirmation").notNull().default("Merci, votre réponse a bien été enregistrée."),
    // Heuristique volontairement simple (pas de correspondance de champs
    // configurable en V1) : voir soumettreReponseFormulaire(),
    // src/lib/actions/one-form.ts.
    creerLeadALaReponse: boolean("creer_lead_a_la_reponse").notNull().default(false),
    // Notification par email au créateur à chaque réponse (2026-09-17) —
    // opt-in comme creerLeadALaReponse, dégrade proprement (silencieux) tant
    // que RESEND_API_KEY n'est pas configurée, voir src/lib/email/client.ts.
    notifierParEmail: boolean("notifier_par_email").notNull().default(false),
    // Disponibilité (2026-09-17) — toutes nullables : un formulaire sans
    // limite n'a ni date ni plafond. Vérifiées dans soumettreReponseFormulaire()
    // ET affichées sur la page publique avant même d'afficher le formulaire.
    ouvertureLe: timestamp("ouverture_le"),
    fermetureLe: timestamp("fermeture_le"),
    limiteReponses: integer("limite_reponses"),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("formulaire_entreprise_idx").on(table.entrepriseId),
    pgPolicy("lecture_publique_ou_entreprise", {
      for: "select",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true) OR (${table.publie} = true AND nullif(current_setting('app.entreprise_id', true), '') IS NULL)`,
    }),
    pgPolicy("ecriture_entreprise", {
      for: "insert",
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("modification_entreprise", {
      for: "update",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("suppression_entreprise", {
      for: "delete",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Lecture publique dérivée du `formulaire` parent (le champ lui-même ne
 * porte pas `publie`) — même idiome nullif/current_setting que ci-dessus,
 * combiné à une sous-requête sur le formulaire parent.
 */
export const champFormulaire = pgTable(
  "champ_formulaire",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    formulaireId: text("formulaire_id")
      .notNull()
      .references(() => formulaire.id),
    type: typeChampFormulaire("type").notNull(),
    libelle: text("libelle").notNull(),
    obligatoire: boolean("obligatoire").notNull().default(false),
    options: json("options").$type<string[]>(),
    ordre: integer("ordre").notNull().default(0),
  },
  (table) => [
    index("champ_formulaire_entreprise_idx").on(table.entrepriseId),
    index("champ_formulaire_formulaire_idx").on(table.formulaireId),
    pgPolicy("lecture_publique_ou_entreprise", {
      for: "select",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true) OR (nullif(current_setting('app.entreprise_id', true), '') IS NULL AND EXISTS (SELECT 1 FROM ${formulaire} WHERE ${formulaire.id} = ${table.formulaireId} AND ${formulaire.publie} = true))`,
    }),
    pgPolicy("ecriture_entreprise", {
      for: "insert",
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("modification_entreprise", {
      for: "update",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("suppression_entreprise", {
      for: "delete",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Volontairement AUCUNE lecture ni écriture anonyme, contrairement à
 * `formulaire`/`champFormulaire` ci-dessus — la Server Action publique de
 * soumission résout `formulaire` par son slug (lecture anonyme déjà
 * permise ci-dessus), récupère son entrepriseId, puis écrit ici via
 * avecEntreprise(formulaire.entrepriseId, ...) — exactement le patron déjà
 * utilisé par accepterInvitation() (src/lib/actions/invitation.ts).
 * Personne ne doit jamais pouvoir lire les réponses d'un autre.
 */
export const reponseFormulaire = pgTable(
  "reponse_formulaire",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    formulaireId: text("formulaire_id")
      .notNull()
      .references(() => formulaire.id),
    leadId: text("lead_id").references(() => lead.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("reponse_formulaire_entreprise_idx").on(table.entrepriseId),
    index("reponse_formulaire_formulaire_idx").on(table.formulaireId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const valeurChampReponse = pgTable(
  "valeur_champ_reponse",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    reponseFormulaireId: text("reponse_formulaire_id")
      .notNull()
      .references(() => reponseFormulaire.id),
    champFormulaireId: text("champ_formulaire_id")
      .notNull()
      .references(() => champFormulaire.id),
    valeur: text("valeur").notNull(),
  },
  (table) => [
    index("valeur_champ_reponse_entreprise_idx").on(table.entrepriseId),
    index("valeur_champ_reponse_reponse_idx").on(table.reponseFormulaireId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * One Vault (2026-09-17) — gestionnaire de secrets façon Zoho Vault. RLS
 * strictement standard : aucune façade anonyme comme pour `formulaire`
 * (ce module n'a jamais besoin d'être lu sans session). Le filtre
 * privé/partagé (`partage`) est un filtre applicatif, pas une politique RLS
 * — comme `PROPRE` l'est déjà partout ailleurs dans ce projet (portee.ts) :
 * aucune policy de ce dépôt n'encode une notion par-utilisateur, seulement
 * par-entreprise. `motDePasse`/`notes` ne sont jamais stockés en clair —
 * chiffrés ensemble dans `contenuChiffre` via src/lib/vault/crypto.ts
 * (AES-256-GCM, clé maîtresse côté serveur).
 */
export const secretVault = pgTable(
  "secret_vault",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    titre: text("titre").notNull(),
    identifiant: text("identifiant"), // nom d'utilisateur/email, en clair — utile pour la liste sans déchiffrer
    url: text("url"),
    contenuChiffre: text("contenu_chiffre").notNull(), // base64(iv+authTag+ciphertext) de { motDePasse, notes }
    partage: boolean("partage").notNull().default(false),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    misAJourLe: timestamp("mis_a_jour_le").notNull().defaultNow(),
    // Corbeille (2026-09-17) — suppression douce : nul = actif, sinon dans la
    // corbeille (récupérable via restaurerSecret()). La suppression réelle
    // (supprimerDefinitivement()) exige que ce champ soit déjà renseigné —
    // jamais un raccourci direct depuis la liste principale.
    supprimeLe: timestamp("supprime_le"),
  },
  (table) => [
    index("secret_vault_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Journalise chaque révélation d'un mot de passe (pas la simple
 * consultation de la liste, qui n'affiche que titre/identifiant/URL en
 * clair) — même patron que `journalAccesDocument` ci-dessus : `secretId`
 * sans référence (survit à une suppression réelle du secret, droit à
 * l'effacement). `action` : "consultation" | "modification" | "suppression"
 * | "restauration".
 */
export const journalAccesSecretVault = pgTable(
  "journal_acces_secret_vault",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    secretId: text("secret_id").notNull(),
    utilisateurId: text("utilisateur_id")
      .notNull()
      .references(() => utilisateur.id),
    action: text("action").notNull(), // "consultation" | "modification" | "suppression"
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("journal_acces_secret_vault_entreprise_idx").on(table.entrepriseId),
    index("journal_acces_secret_vault_secret_idx").on(table.secretId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Verrouillage à la carte, indépendant du forfait (docs/palier-6-*, section
// 5) — voir disponibleAddon() dans src/lib/plans.ts. Réservé pour l'instant
// à l'addon "MARKETING" (Campagnes/automatisations/Page d'atterrissage,
// docs/strategie-*, section 7 : "Modules complémentaires... en options à
// l'unité") ; la Facturation d'abonnements récurrents elle-même n'est pas
// construite dans cette session (voir commentaire plus haut), mais la table
// est prête à accueillir son addon le jour où elle le sera.
export const addonActif = pgTable(
  "addon_actif",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    addon: text("addon").notNull(), // "MARKETING", et d'autres à l'avenir
    prixMensuel: integer("prix_mensuel").notNull(),
    activeLe: timestamp("active_le").notNull().defaultNow(),
  },
  (table) => [
    index("addon_actif_entreprise_idx").on(table.entrepriseId),
    uniqueIndex("addon_actif_entreprise_addon_unique").on(table.entrepriseId, table.addon),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Booking (équivalent Zoho Bookings, échange du 2026-09-13) — un Admin
// configure des services et la disponibilité hebdomadaire de son personnel ;
// un client externe réserve un créneau sur une page publique, sans compte.
// Module volontairement indépendant du CRM (voir CLAUDE.md, "Indépendance
// des modules") : reservation porte ses propres coordonnées client
// (clientNom/clientTelephone/clientEmail), contactId n'étant qu'un lien
// best-effort optionnel — jamais requis, jamais créé automatiquement,
// puisque contact.assigneAId est NOT NULL et qu'une entreprise doit pouvoir
// acheter Booking sans avoir le CRM. Seule parametreReservation (slug public
// → entrepriseId) a une politique de lecture anonyme, à l'identique de
// pageAtterrissage — service_reservable/intervenant_reservation/
// disponibilite_reservation/reservation restent en RLS stricte : toute
// lecture publique (services, personnel, créneaux libres) passe par une
// Server Action qui résout d'abord entrepriseId depuis le slug puis
// interroge via avecEntreprise(), jamais une policy SELECT anonyme
// directement sur ces tables (qui exposerait sinon nom/téléphone/email de
// tous les clients d'une entreprise à n'importe quelle session anonyme).
export const statutReservation = pgEnum("statut_reservation", ["CONFIRMEE", "ANNULEE", "TERMINEE", "ABSENCE"]);
export const jourSemaine = pgEnum("jour_semaine", ["LUNDI", "MARDI", "MERCREDI", "JEUDI", "VENDREDI", "SAMEDI", "DIMANCHE"]);

export const parametreReservation = pgTable(
  "parametre_reservation",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    slug: text("slug").notNull().unique(),
    titre: text("titre").notNull().default("Prendre rendez-vous"),
    texte: text("texte"),
    publie: boolean("publie").notNull().default(false),
    delaiMinimumHeures: integer("delai_minimum_heures").notNull().default(24),
    delaiMaximumJours: integer("delai_maximum_jours").notNull().default(60),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("parametre_reservation_entreprise_unique").on(table.entrepriseId),
    index("parametre_reservation_entreprise_idx").on(table.entrepriseId),
    // Même patron exact que pageAtterrissage : lecture permissive uniquement
    // quand publie = true ET aucune session active (nullif(...) IS NULL,
    // jamais IS NULL seul — sur une connexion Neon fraîche current_setting
    // renvoie '', pas NULL, voir CLAUDE.md), écriture toujours strictement
    // scopée à l'entreprise.
    pgPolicy("lecture_publique_ou_entreprise", {
      for: "select",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true) OR (${table.publie} = true AND nullif(current_setting('app.entreprise_id', true), '') IS NULL)`,
    }),
    pgPolicy("ecriture_entreprise", {
      for: "insert",
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("modification_entreprise", {
      for: "update",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("suppression_entreprise", {
      for: "delete",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const serviceReservable = pgTable(
  "service_reservable",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(),
    description: text("description"),
    dureeMinutes: integer("duree_minutes").notNull(),
    dureeTamponMinutes: integer("duree_tampon_minutes").notNull().default(0),
    prixFcfa: integer("prix_fcfa").notNull().default(0),
    actif: boolean("actif").notNull().default(true),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("service_reservable_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Enveloppe opt-in d'un utilisateur comme personnel réservable — nom/photo
// affichés par jointure sur utilisateur, jamais dupliqués ici.
export const intervenantReservation = pgTable(
  "intervenant_reservation",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    utilisateurId: text("utilisateur_id")
      .notNull()
      .references(() => utilisateur.id),
    actif: boolean("actif").notNull().default(true),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("intervenant_reservation_utilisateur_unique").on(table.utilisateurId),
    index("intervenant_reservation_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Fenêtres hebdomadaires récurrentes — plusieurs lignes par (intervenantId,
// jourSemaine) autorisées (ex. coupure déjeuner : 09:00-12:00 et 14:00-18:00).
// v1 : tout intervenant actif peut effectuer tout service actif (pas de
// table de jonction service <-> intervenant) — écart volontaire, connu.
export const disponibiliteReservation = pgTable(
  "disponibilite_reservation",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    intervenantId: text("intervenant_id")
      .notNull()
      .references(() => intervenantReservation.id),
    jourSemaine: jourSemaine("jour_semaine").notNull(),
    heureDebut: time("heure_debut").notNull(),
    heureFin: time("heure_fin").notNull(),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("disponibilite_reservation_intervenant_idx").on(table.intervenantId),
    index("disponibilite_reservation_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const reservation = pgTable(
  "reservation",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    numero: text("numero").notNull(), // RDV-2026-000123, voir genererNumeroReservation()
    serviceId: text("service_id")
      .notNull()
      .references(() => serviceReservable.id),
    intervenantId: text("intervenant_id")
      .notNull()
      .references(() => intervenantReservation.id),
    dateDebut: timestamp("date_debut", { withTimezone: true }).notNull(),
    dateFin: timestamp("date_fin", { withTimezone: true }).notNull(),
    // Copiés au moment de la réservation — un changement ultérieur du
    // service ne doit jamais réécrire l'historique (même principe que
    // revisionSalaire).
    dureeMinutesReservee: integer("duree_minutes_reservee").notNull(),
    prixFcfaReserve: integer("prix_fcfa_reserve").notNull(),
    statut: statutReservation("statut").notNull().default("CONFIRMEE"),
    clientNom: text("client_nom").notNull(),
    clientTelephone: text("client_telephone").notNull(),
    clientEmail: text("client_email"),
    notes: text("notes"),
    // Lien best-effort optionnel vers un Contact CRM existant (jamais requis,
    // jamais créé automatiquement) — voir commentaire de section plus haut.
    contactId: text("contact_id").references(() => contact.id),
    motifAnnulation: text("motif_annulation"),
    annuleeLe: timestamp("annulee_le"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("reservation_entreprise_numero_unique").on(table.entrepriseId, table.numero),
    index("reservation_entreprise_idx").on(table.entrepriseId),
    index("reservation_intervenant_idx").on(table.intervenantId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    // La contrainte d'exclusion anti-chevauchement (EXCLUDE USING gist) n'est
    // pas représentable par le DSL Drizzle — ajoutée à la main dans la
    // migration 0075 (première utilisation de EXCLUDE/btree_gist du projet,
    // voir le commentaire de cette migration pour la justification).
  ]
).enableRLS();

// Recrutement (équivalent Zoho Recruit, échange du 2026-09-13) — un Admin
// publie des postes ouverts ; un candidat externe postule sans compte sur
// une page publique (CV inclus). Même patron exact que Booking pour la
// résolution publique (parametreRecrutement, seule table avec lecture
// anonyme, miroir de parametreReservation/pageAtterrissage) — posteOuvert et
// candidature restent en RLS stricte, lus uniquement via avecEntreprise()
// après résolution du slug côté serveur, jamais de policy SELECT anonyme
// directement dessus (qui exposerait les coordonnées des candidats).
// L'embauche réutilise le flux invitation existant tel quel (voir
// convertirCandidatureEnEmploye(), src/lib/actions/recrutement.ts) —
// candidature.invitationId n'existe que pour empêcher une double conversion.
export const statutCandidature = pgEnum("statut_candidature", ["RECUE", "EN_EXAMEN", "ENTRETIEN", "OFFRE", "EMBAUCHE", "REJETEE"]);

export const parametreRecrutement = pgTable(
  "parametre_recrutement",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    slug: text("slug").notNull().unique(),
    titre: text("titre").notNull().default("Nos offres d'emploi"),
    texte: text("texte"),
    // "Ce que nous offrons" (2026-09-19) — liste libre saisie par l'Admin,
    // affichée en cartes sur la page publique. Jamais de valeurs par défaut
    // inventées : sans saisie, la section n'apparaît pas.
    avantages: json("avantages").$type<string[]>(),
    publie: boolean("publie").notNull().default(false),
    // Le candidat est prévenu par email à chaque changement de statut (2026-10-11) ; l'Administrateur peut le couper.
    notifierCandidats: boolean("notifier_candidats").notNull().default(true),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("parametre_recrutement_entreprise_unique").on(table.entrepriseId),
    index("parametre_recrutement_entreprise_idx").on(table.entrepriseId),
    // Même patron exact que pageAtterrissage/parametreReservation.
    pgPolicy("lecture_publique_ou_entreprise", {
      for: "select",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true) OR (${table.publie} = true AND nullif(current_setting('app.entreprise_id', true), '') IS NULL)`,
    }),
    pgPolicy("ecriture_entreprise", {
      for: "insert",
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("modification_entreprise", {
      for: "update",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("suppression_entreprise", {
      for: "delete",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const posteOuvert = pgTable(
  "poste_ouvert",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    titre: text("titre").notNull(),
    description: text("description"),
    lieu: text("lieu"),
    // CDI, CDD, Stage, Freelance... (2026-09-19) — libellé libre validé côté
    // serveur contre une liste fermée, voir TYPES_CONTRAT.
    typeContrat: text("type_contrat"),
    actif: boolean("actif").notNull().default(true),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("poste_ouvert_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const candidature = pgTable(
  "candidature",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    posteId: text("poste_id")
      .notNull()
      .references(() => posteOuvert.id),
    nom: text("nom").notNull(),
    telephone: text("telephone").notNull(),
    email: text("email"),
    message: text("message"),
    cvCleStockage: text("cv_cle_stockage").notNull(),
    cvNomFichier: text("cv_nom_fichier").notNull(),
    cvTypeMime: text("cv_type_mime").notNull(),
    cvTailleOctets: integer("cv_taille_octets").notNull(),
    statut: statutCandidature("statut").notNull().default("RECUE"),
    assigneAId: text("assigne_a_id").references(() => utilisateur.id),
    // Posé une fois convertie en embauche (voir convertirCandidatureEnEmploye())
    // — empêche une double conversion de la même candidature.
    invitationId: text("invitation_id").references(() => invitation.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("candidature_entreprise_idx").on(table.entrepriseId),
    index("candidature_poste_idx").on(table.posteId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Assistance client (équivalent Zoho Desk, échange du 2026-09-13) — premier
// vrai usage du rôle CLIENT pour une connexion réelle (portail /portail,
// voir src/app/portail/). Miroir de ticketRH/categorieTicketRH/messageTicketRH
// (RH, section 22 du roadmap), mais le demandeur est un Contact CRM, jamais
// un utilisateur interne — d'où deux colonnes d'auteur nullables sur
// messageTicketSupport (un message vient soit d'un agent interne, soit du
// client), impossible chez ticketRH où tout le monde est un utilisateur.
// L'isolation par Contact individuel (pas seulement par entreprise) se fait
// en application (voir src/lib/portail/acces.ts), la RLS ne protège ici que
// la frontière entre entreprises comme partout ailleurs.
export const statutTicketSupport = pgEnum("statut_ticket_support", ["OUVERT", "EN_COURS", "RESOLU", "FERME"]);

export const categorieTicketSupport = pgTable(
  "categorie_ticket_support",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(),
    agentId: text("agent_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("categorie_ticket_support_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const ticketSupport = pgTable(
  "ticket_support",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    categorieId: text("categorie_id")
      .notNull()
      .references(() => categorieTicketSupport.id),
    // Le demandeur est un Contact, jamais un utilisateur — un ticket peut
    // exister même si ce Contact n'a pas (encore) de compte portail.
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id),
    titre: text("titre").notNull(),
    description: text("description"),
    statut: statutTicketSupport("statut").notNull().default("OUVERT"),
    assigneAId: text("assigne_a_id").references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    resoluLe: timestamp("resolu_le"),
  },
  (table) => [
    index("ticket_support_entreprise_idx").on(table.entrepriseId),
    index("ticket_support_categorie_idx").on(table.categorieId),
    index("ticket_support_contact_idx").on(table.contactId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const messageTicketSupport = pgTable(
  "message_ticket_support",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    ticketId: text("ticket_id")
      .notNull()
      .references(() => ticketSupport.id, { onDelete: "cascade" }),
    // Exactement l'un des deux — jamais les deux, jamais aucun. Contrainte
    // CHECK posée à la main en migration (num_nonnulls = 1), le DSL Drizzle
    // ne représente pas ce genre de contrainte multi-colonnes.
    auteurUtilisateurId: text("auteur_utilisateur_id").references(() => utilisateur.id),
    auteurContactId: text("auteur_contact_id").references(() => contact.id),
    contenu: text("contenu").notNull(),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("message_ticket_support_entreprise_idx").on(table.entrepriseId),
    index("message_ticket_support_ticket_idx").on(table.ticketId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Espace personnel Admin (Tranche 4, 2026-09-14) — bloc-notes strictement
// privé, une seule ligne par utilisateur (upsert). La RLS protège la
// frontière entre entreprises comme partout ailleurs, mais ne peut pas
// distinguer deux utilisateurs de la même entreprise (même entrepriseId des
// deux côtés) — même limite déjà rencontrée pour ticketSupport/
// messageTicketSupport (voir src/lib/portail/acces.ts) : l'isolation
// individuelle est donc renforcée en application, jamais seulement en base
// (voir src/lib/actions/note-personnelle.ts, qui filtre systématiquement
// sur utilisateurId = soi-même). Personne d'autre, pas même un autre Admin,
// ne doit lire la note d'un collègue.
export const notePersonnelle = pgTable(
  "note_personnelle",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    utilisateurId: text("utilisateur_id")
      .notNull()
      .references(() => utilisateur.id),
    contenu: text("contenu").notNull().default(""),
    misAJourLe: timestamp("mis_a_jour_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("note_personnelle_utilisateur_unique").on(table.utilisateurId),
    index("note_personnelle_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Lien public d'un devis ou d'une facture envoyé au client (2026-09-20) : le
// client le consulte, l'accepte ou le refuse, puis règle — sans compte. Table à
// part plutôt qu'une lecture anonyme sur devis/facture elles-mêmes : la lecture
// anonyme ne révèle ici qu'un jeton -> (entreprise, document), jamais un
// montant ; les données du document sont ensuite lues via avecEntreprise().
// Même patron que `invitation` : lecture permissive seulement quand
// app.entreprise_id n'est pas positionné, écriture toujours stricte.
export const lienClientDocument = pgTable(
  "lien_client_document",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    devisId: text("devis_id").references(() => devis.id),
    factureId: text("facture_id").references(() => facture.id),
    jeton: text("jeton").notNull().unique(),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("lien_client_document_entreprise_idx").on(table.entrepriseId),
    uniqueIndex("lien_client_document_devis_unique").on(table.devisId),
    uniqueIndex("lien_client_document_facture_unique").on(table.factureId),
    pgPolicy("lecture_par_jeton_ou_entreprise", {
      for: "select",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true) OR nullif(current_setting('app.entreprise_id', true), '') IS NULL`,
    }),
    pgPolicy("ecriture_entreprise", {
      for: "insert",
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("modification_entreprise", {
      for: "update",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("suppression_entreprise", {
      for: "delete",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Lien de désinscription (2026-12-13) : le jeton, unique secret de la page publique « Se désinscrire », rattaché à UN prospect (lead) ou UN contact
 * et, pour une campagne, à cette campagne (pour compter les désinscriptions qu'elle a provoquées). Même modèle que `lien_client_document` : lecture
 * anonyme permise seulement quand `app.entreprise_id` n'est pas positionné (résolution du jeton), jamais en écriture ; l'identifiant d'entreprise
 * lu sert ensuite à tout relire via `avecEntreprise()`.
 */
export const lienDesinscription = pgTable(
  "lien_desinscription",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    jeton: text("jeton").notNull().unique(),
    leadId: text("lead_id").references(() => lead.id, { onDelete: "cascade" }),
    contactId: text("contact_id").references(() => contact.id, { onDelete: "cascade" }),
    campagneId: text("campagne_id").references(() => campagne.id, { onDelete: "cascade" }),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    utiliseLe: timestamp("utilise_le"),
  },
  (table) => [
    index("lien_desinscription_entreprise_idx").on(table.entrepriseId),
    index("lien_desinscription_campagne_idx").on(table.campagneId),
    pgPolicy("lecture_par_jeton_ou_entreprise", {
      for: "select",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true) OR nullif(current_setting('app.entreprise_id', true), '') IS NULL`,
    }),
    pgPolicy("ecriture_entreprise", {
      for: "insert",
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("modification_entreprise", {
      for: "update",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
    pgPolicy("suppression_entreprise", {
      for: "delete",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Chiffres saisis à la main pour les indicateurs commerciaux (2026-12-13) : ce que Vertex One ne peut pas deviner — le nombre de visiteurs (ou de
 * messages reçus) du mois et les dépenses de publicité. Une ligne par entreprise et par mois (`mois` = AAAA-MM). Saisis par l'Administrateur.
 */
export const indicateurMensuel = pgTable(
  "indicateur_mensuel",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    mois: text("mois").notNull(),
    visiteurs: integer("visiteurs"),
    depensesMarketing: integer("depenses_marketing"),
    modifieLe: timestamp("modifie_le").notNull().defaultNow(),
    modifieParId: text("modifie_par_id").references(() => utilisateur.id),
  },
  (table) => [
    uniqueIndex("indicateur_mensuel_entreprise_mois_unique").on(table.entrepriseId, table.mois),
    index("indicateur_mensuel_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/** Étiquette libre (2026-12-14) : un mot-clé de couleur que l'équipe pose sur ses contacts (« VIP », « À relancer », « Boutique »…). Nom unique par entreprise. */
export const etiquette = pgTable(
  "etiquette",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(),
    couleur: text("couleur").notNull().default("BLEU"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("etiquette_entreprise_nom_unique").on(table.entrepriseId, table.nom),
    index("etiquette_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const contactEtiquette = pgTable(
  "contact_etiquette",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    etiquetteId: text("etiquette_id")
      .notNull()
      .references(() => etiquette.id, { onDelete: "cascade" }),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("contact_etiquette_unique").on(table.contactId, table.etiquetteId),
    index("contact_etiquette_entreprise_idx").on(table.entrepriseId),
    index("contact_etiquette_etiquette_idx").on(table.etiquetteId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Suivi des e-mails chez Resend (2026-12-14) : relie l'identifiant d'un e-mail chez le prestataire à l'entreprise et à l'e-mail enregistré. Le webhook de Resend
 * est anonyme : il retrouve l'entreprise par cet identifiant (lecture permise seulement quand `app.entreprise_id` n'est pas positionné, même modèle que
 * `lien_desinscription`), puis écrit l'événement via `avecEntreprise()`.
 */
export const suiviEmailResend = pgTable(
  "suivi_email_resend",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    resendId: text("resend_id").notNull().unique(),
    emailEnvoyeId: text("email_envoye_id").notNull(),
    campagneId: text("campagne_id"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("suivi_email_resend_entreprise_idx").on(table.entrepriseId),
    pgPolicy("lecture_par_identifiant_ou_entreprise", {
      for: "select",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true) OR nullif(current_setting('app.entreprise_id', true), '') IS NULL`,
    }),
    pgPolicy("ecriture_entreprise", {
      for: "insert",
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/** Événement reçu de Resend pour un e-mail (2026-12-14) : ouvert, clic, rebond (non livré) ou plainte (marqué comme indésirable). */
export const evenementEmail = pgTable(
  "evenement_email",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    emailEnvoyeId: text("email_envoye_id").notNull(),
    campagneId: text("campagne_id"),
    type: text("type").notNull(), // OUVERT | CLIC | REBOND | PLAINTE
    lien: text("lien"),
    // Identifiant de l'événement chez Resend : un événement rejoué (Resend réessaie) n'est jamais compté deux fois.
    evenementResendId: text("evenement_resend_id"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("evenement_email_entreprise_idx").on(table.entrepriseId),
    index("evenement_email_campagne_idx").on(table.campagneId),
    uniqueIndex("evenement_email_resend_unique").on(table.evenementResendId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Listes de prix (2026-11-03, priorité 3.10) : « Revendeurs », « Grossistes »… Une liste a une remise globale en % sur le prix de vente
// et des prix fixes par produit (qui l'emportent sur la remise). Rattachée à un client, elle pré-remplit les prix de ses documents ; le prix
// reste modifiable sur le document.
export const listePrix = pgTable(
  "liste_prix",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    nom: text("nom").notNull(),
    remisePourcent: integer("remise_pourcent").notNull().default(0),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("liste_prix_nom_unique").on(table.entrepriseId, table.nom),
    index("liste_prix_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

export const prixListe = pgTable(
  "prix_liste",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    listeId: text("liste_id")
      .notNull()
      .references(() => listePrix.id, { onDelete: "cascade" }),
    produitId: text("produit_id")
      .notNull()
      .references(() => produit.id, { onDelete: "cascade" }),
    prix: integer("prix").notNull(),
  },
  (table) => [
    uniqueIndex("prix_liste_unique").on(table.listeId, table.produitId),
    index("prix_liste_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

// Numéro de série d'une unité (2026-11-03) : EN_STOCK, VENDU (document de vente et date) ou RETIRE (casse, perte…). Une vente prend
// automatiquement les plus anciens numéros en stock ; annuler la vente les remet en stock. Le numéro est normalisé (majuscules) et unique
// pour un produit.
export const numeroSerie = pgTable(
  "numero_serie",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    produitId: text("produit_id")
      .notNull()
      .references(() => produit.id, { onDelete: "cascade" }),
    numero: text("numero").notNull(),
    statut: text("statut").notNull().default("EN_STOCK"),
    entreLe: timestamp("entre_le").notNull().defaultNow(),
    venduLe: timestamp("vendu_le"),
    documentType: text("document_type"),
    documentId: text("document_id"),
    // Garantie (2026-11-04) : date de fin AAAA-MM-JJ, posée à la vente d'après `produit.dureeGarantieMois` ; nulle = pas de garantie suivie.
    garantieFin: text("garantie_fin"),
  },
  (table) => [
    uniqueIndex("numero_serie_produit_numero_unique").on(table.produitId, table.numero),
    index("numero_serie_entreprise_idx").on(table.entrepriseId),
    index("numero_serie_produit_statut_idx").on(table.produitId, table.statut),
    index("numero_serie_document_idx").on(table.documentId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Section analytique (priorité 4.5) : un axe de lecture du résultat autre que le plan comptable — un projet, une agence, un
 * département. Une écriture porte au plus une section ; les lignes d'un même document la partagent.
 */
export const sectionAnalytique = pgTable(
  "section_analytique",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    axe: text("axe").notNull().default("AUTRE"), // PROJET | AGENCE | AUTRE
    code: text("code").notNull(),
    libelle: text("libelle").notNull(),
    actif: boolean("actif").notNull().default(true),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("section_analytique_entreprise_code_unique").on(table.entrepriseId, table.code),
    index("section_analytique_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Taux de change (priorité 4.7) : combien de FCFA vaut une unité de devise étrangère, en millièmes de FCFA (EUR à 655,957 = 655957),
 * à une date d'effet. Entier pour ne jamais accumuler d'erreur d'arrondi. La comptabilité reste en FCFA : ces taux ne servent qu'à
 * afficher l'équivalent d'un montant dans une autre devise.
 */
export const tauxChange = pgTable(
  "taux_change",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    devise: text("devise").notNull(), // code à trois lettres : EUR, USD…
    tauxMilliemes: integer("taux_milliemes").notNull(),
    dateEffet: text("date_effet").notNull(), // AAAA-MM-JJ
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("taux_change_devise_date_unique").on(table.entrepriseId, table.devise, table.dateEffet),
    index("taux_change_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Suivi des déclarations fiscales (priorité 4.8) : pour chaque déclaration (TVA d'un mois, impôt sur les sociétés d'un exercice…),
 * son échéance et où elle en est (à faire, déclarée, payée). Vertex One ne télédéclare pas : c'est un aide-mémoire daté, avec le
 * montant et la référence du récépissé saisis par l'entreprise.
 */
export const declarationFiscale = pgTable(
  "declaration_fiscale",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    type: text("type").notNull(), // TVA | IS | AUTRE
    periode: text("periode").notNull(), // AAAA-MM (TVA) ou AAAA (impôt sur les sociétés)
    echeance: text("echeance").notNull(), // AAAA-MM-JJ
    statut: text("statut").notNull().default("A_FAIRE"), // A_FAIRE | DECLAREE | PAYEE
    montant: integer("montant"),
    reference: text("reference"),
    declareeLe: timestamp("declaree_le"),
    modifieParId: text("modifie_par_id").references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("declaration_fiscale_periode_unique").on(table.entrepriseId, table.type, table.periode),
    index("declaration_fiscale_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Rappel d'anniversaire déjà envoyé (2026-11-04) : une ligne par personne et par année, pour qu'une tâche rejouée ne prévienne jamais
 * deux fois. `cibleType` : UTILISATEUR (collaborateur avec compte) ou STAGIAIRE (stagiaire académique).
 */
export const rappelAnniversaire = pgTable(
  "rappel_anniversaire",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    cibleType: text("cible_type").notNull(),
    cibleId: text("cible_id").notNull(),
    annee: integer("annee").notNull(),
    envoyeLe: timestamp("envoye_le").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("rappel_anniversaire_unique").on(table.entrepriseId, table.cibleType, table.cibleId, table.annee),
    index("rappel_anniversaire_entreprise_idx").on(table.entrepriseId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Tâches du poste (2026-11-05) : les responsabilités permanentes ou récurrentes d'une personne dans son poste (« relancer les factures en
 * retard », « clôturer la caisse »), par opposition aux tâches de projet, ponctuelles. Posées par l'Administrateur ou par le manager de la
 * personne, lues sur sa fiche par elle, son manager et l'Administrateur.
 */
export const tachePoste = pgTable(
  "tache_poste",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    utilisateurId: text("utilisateur_id")
      .notNull()
      .references(() => utilisateur.id),
    titre: text("titre").notNull(),
    description: text("description"),
    frequence: text("frequence").notNull().default("PERMANENTE"), // PERMANENTE | QUOTIDIENNE | HEBDOMADAIRE | MENSUELLE | TRIMESTRIELLE | ANNUELLE
    ordre: integer("ordre").notNull().default(0),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("tache_poste_entreprise_idx").on(table.entrepriseId),
    index("tache_poste_utilisateur_idx").on(table.utilisateurId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Missions (2026-11-22) : ce qu'une personne doit accomplir sur une durée donnée — la semaine, le mois, une longue période — ou en
 * permanence. Différent des tâches du poste (liste de responsabilités sans suivi) et des tâches de projet (ponctuelles, liées à un
 * client) : une mission a un résultat attendu, une période, un avancement et un point de suivi. Posée par l'Administrateur ou le manager
 * de la personne (jamais par elle-même) ; la personne en suit l'avancement. Les jours sont des textes AAAA-MM-JJ lus à l'heure de Douala.
 * horizon : HEBDOMADAIRE | MENSUELLE | LONGUE_DUREE | PERMANENTE (sans date de fin) ; statut : EN_COURS | TERMINEE | ANNULEE.
 */
export const mission = pgTable(
  "mission",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    utilisateurId: text("utilisateur_id")
      .notNull()
      .references(() => utilisateur.id),
    titre: text("titre").notNull(),
    description: text("description"),
    resultatAttendu: text("resultat_attendu"),
    horizon: text("horizon").notNull(),
    dateDebut: text("date_debut").notNull(),
    dateFin: text("date_fin"),
    statut: text("statut").notNull().default("EN_COURS"),
    avancement: integer("avancement").notNull().default(0),
    noteSuivi: text("note_suivi"),
    suiviLe: timestamp("suivi_le"),
    creeParId: text("cree_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    termineeLe: timestamp("terminee_le"),
    // Renouvellement automatique (2026-11-22) : une mission hebdomadaire ou mensuelle qui se recrée toute seule à la fin de sa période
    // (le worker la clôture, statut CLOTUREE, et crée la suivante avec le même texte et un avancement à zéro). `precedenteId` chaîne les
    // périodes ; `suivanteCreeeLe` empêche tout double renouvellement.
    reconduction: boolean("reconduction").notNull().default(false),
    precedenteId: text("precedente_id"),
    suivanteCreeeLe: timestamp("suivante_creee_le"),
  },
  (table) => [
    index("mission_entreprise_idx").on(table.entrepriseId),
    index("mission_utilisateur_idx").on(table.utilisateurId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Demande de création de fiche (2026-11-22) : un Manager qui veut ajouter un collaborateur dépose une DEMANDE, que l'Administrateur confirme
 * (en pouvant corriger les informations) avant qu'aucune invitation ne parte. Tant qu'elle n'est pas confirmée, il n'existe ni invitation, ni
 * compte, ni fiche. Aucun salaire ici : la rémunération est saisie par l'Administrateur seul, sur la fiche, une fois le compte activé.
 * Les jours sont des textes AAAA-MM-JJ. statut : EN_ATTENTE | CONFIRMEE | REFUSEE | ANNULEE.
 */
export const demandeCollaborateur = pgTable(
  "demande_collaborateur",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    demandeParId: text("demande_par_id")
      .notNull()
      .references(() => utilisateur.id),
    email: text("email").notNull(),
    poste: text("poste").notNull(),
    typeContrat: text("type_contrat").notNull(),
    dateEmbauche: text("date_embauche").notNull(),
    dateFin: text("date_fin"),
    dateNaissance: text("date_naissance"),
    responsableId: text("responsable_id"),
    statut: text("statut").notNull().default("EN_ATTENTE"),
    motifRefus: text("motif_refus"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    decideLe: timestamp("decide_le"),
    decideParId: text("decide_par_id"),
    invitationId: text("invitation_id"),
  },
  (table) => [
    index("demande_collaborateur_entreprise_idx").on(table.entrepriseId),
    uniqueIndex("demande_collaborateur_en_attente_unique").on(table.entrepriseId, table.email).where(sql`${table.statut} = 'EN_ATTENTE'`),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Transfert d'un employé d'une entreprise à une autre du MÊME groupe (2026-11-22). Une demande vit en DEUX lignes miroir, une dans chaque
 * entreprise (sens SORTANT chez l'entreprise d'origine, ENTRANT chez celle d'accueil, reliées par `transfertId`) : la RLS reste strictement par
 * entreprise, sans lecture croisée. Les noms sont recopiés à la création (l'autre entreprise ne lit jamais les tables de celle-ci). Rien ne
 * bouge avant l'accord de l'Administrateur d'accueil. statut : EN_ATTENTE | ACCEPTE | REFUSE | ANNULE.
 */
export const transfertEmploye = pgTable(
  "transfert_employe",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    sens: text("sens").notNull(), // SORTANT | ENTRANT
    transfertId: text("transfert_id").notNull(),
    entrepriseSourceId: text("entreprise_source_id")
      .notNull()
      .references(() => entreprise.id),
    entrepriseCibleId: text("entreprise_cible_id")
      .notNull()
      .references(() => entreprise.id),
    nomEntrepriseSource: text("nom_entreprise_source").notNull(),
    nomEntrepriseCible: text("nom_entreprise_cible").notNull(),
    utilisateurSourceId: text("utilisateur_source_id")
      .notNull()
      .references(() => utilisateur.id),
    nomPersonne: text("nom_personne").notNull(),
    poste: text("poste"),
    rolePersonne: text("role_personne").notNull(),
    message: text("message"),
    statut: text("statut").notNull().default("EN_ATTENTE"),
    proposeParId: text("propose_par_id")
      .notNull()
      .references(() => utilisateur.id),
    nomProposePar: text("nom_propose_par").notNull(),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    decideLe: timestamp("decide_le"),
    motifDecision: text("motif_decision"),
    nouvelUtilisateurId: text("nouvel_utilisateur_id"),
  },
  (table) => [
    index("transfert_employe_entreprise_idx").on(table.entrepriseId),
    index("transfert_employe_transfert_idx").on(table.transfertId),
    uniqueIndex("transfert_employe_en_attente_unique").on(table.utilisateurSourceId, table.sens).where(sql`${table.statut} = 'EN_ATTENTE'`),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Rapport écrit adressé à un supérieur (2026-11-10). Un Employé écrit à l'un des Managers de l'entreprise ; un Manager écrit à son supérieur
 * (son responsable direct et ceux au-dessus de lui) ou à un Administrateur. Confidentiel : seuls l'auteur et le destinataire le lisent,
 * l'Administrateur compris quand il n'est ni l'un ni l'autre. Jamais supprimé ni modifié après l'envoi (c'est une trace écrite).
 */
export const rapportHierarchique = pgTable(
  "rapport_hierarchique",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    auteurId: text("auteur_id")
      .notNull()
      .references(() => utilisateur.id),
    destinataireId: text("destinataire_id")
      .notNull()
      .references(() => utilisateur.id),
    objet: text("objet").notNull(),
    contenu: text("contenu").notNull(),
    // Modèle choisi (MISSION, TRAVAUX, ACTIVITE, INCIDENT, DEMANDE, LIBRE) et rubriques remplies ; null pour un rapport d'avant les modèles.
    // `contenu` garde toujours le texte complet (aperçu, anciens écrans).
    modele: text("modele"),
    sections: json("sections").$type<{ cle: string; texte: string }[]>(),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    // Rempli quand le destinataire ouvre le rapport (horloge de la base).
    luLe: timestamp("lu_le"),
  },
  (table) => [
    index("rapport_hierarchique_entreprise_idx").on(table.entrepriseId),
    index("rapport_hierarchique_auteur_idx").on(table.auteurId),
    index("rapport_hierarchique_destinataire_idx").on(table.destinataireId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Prime accordée à un collaborateur (2026-11-11). Saisie par l'Administrateur seul, visible de lui et de l'intéressé (comme le salaire).
 * `moisConcerne` = « AAAA-MM ». Tant que `paiementSalaireId` est vide, la prime n'a pas été payée : le prochain paiement de salaire
 * (de ce mois ou d'un mois suivant) l'inclut et la rattache. Une prime déjà payée ne se supprime plus.
 */
export const prime = pgTable(
  "prime",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    dossierRHId: text("dossier_rh_id")
      .notNull()
      .references(() => dossierRH.id),
    // RENDEMENT, TRANSPORT, ANCIENNETE, LOGEMENT, EXCEPTIONNELLE, AUTRE (liste fermée validée côté serveur).
    type: text("type").notNull(),
    montant: integer("montant").notNull(),
    moisConcerne: text("mois_concerne").notNull(),
    motif: text("motif"),
    saisieParId: text("saisie_par_id")
      .notNull()
      .references(() => utilisateur.id),
    paiementSalaireId: text("paiement_salaire_id"),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("prime_entreprise_idx").on(table.entrepriseId),
    index("prime_dossier_rh_idx").on(table.dossierRHId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Paiement d'un salaire = bulletin de paie (2026-11-11). Enregistrer le paiement FIGE le bulletin : salaire de base du moment, primes
 * incluses, retenues saisies à la main, net payé. Aucun calcul de cotisation sociale (CNPS) ni d'IRPP : les retenues sont écrites par
 * l'Administrateur (règle non négociable, voir CLAUDE.md). Un seul paiement par collaborateur et par mois.
 */
export const paiementSalaire = pgTable(
  "paiement_salaire",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    dossierRHId: text("dossier_rh_id")
      .notNull()
      .references(() => dossierRH.id),
    mois: text("mois").notNull(),
    salaireBase: integer("salaire_base").notNull(),
    primes: json("primes").$type<{ type: string; montant: number; motif: string | null }[]>().notNull(),
    totalPrimes: integer("total_primes").notNull(),
    retenues: json("retenues").$type<{ libelle: string; montant: number }[]>().notNull(),
    totalRetenues: integer("total_retenues").notNull(),
    net: integer("net").notNull(),
    datePaiement: text("date_paiement").notNull(),
    modePaiement: text("mode_paiement").notNull(),
    payeParId: text("paye_par_id")
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp("cree_le").notNull().defaultNow(),
    // Vide tant que le bulletin est un brouillon (modifiable, invisible de la personne) ; rempli à l'envoi (horloge de la base), il est alors figé.
    envoyeLe: timestamp("envoye_le"),
  },
  (table) => [
    index("paiement_salaire_entreprise_idx").on(table.entrepriseId),
    uniqueIndex("paiement_salaire_dossier_mois_unique").on(table.dossierRHId, table.mois),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();

/**
 * Trace des modifications faites sur une fiche par une AUTRE entreprise du groupe (2026-11-11). Portée par l'entreprise propriétaire de la fiche
 * (RLS standard) : seule elle la lit. Garde qui (personne et entreprise) a changé quoi, jamais la valeur sensible elle-même.
 */
export const modificationFichePartagee = pgTable(
  "modification_fiche_partagee",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    entrepriseId: text("entreprise_id")
      .notNull()
      .references(() => entreprise.id),
    cibleType: text("cible_type").notNull(), // "UTILISATEUR" | "STAGIAIRE"
    cibleId: text("cible_id").notNull(),
    auteurId: text("auteur_id")
      .notNull()
      .references(() => utilisateur.id),
    auteurNom: text("auteur_nom").notNull(),
    auteurEntrepriseId: text("auteur_entreprise_id").notNull(),
    auteurEntrepriseNom: text("auteur_entreprise_nom").notNull(),
    champs: text("champs").notNull(), // libellés des champs modifiés, séparés par des virgules
    creeLe: timestamp("cree_le").notNull().defaultNow(),
  },
  (table) => [
    index("modification_fiche_partagee_entreprise_idx").on(table.entrepriseId),
    index("modification_fiche_partagee_cible_idx").on(table.cibleId),
    pgPolicy("isolation_entreprise", {
      for: "all",
      using: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
      withCheck: sql`${table.entrepriseId} = current_setting('app.entreprise_id', true)`,
    }),
  ]
).enableRLS();
