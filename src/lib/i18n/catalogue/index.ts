/**
 * Catalogue anglais : un fichier par domaine, fusionnés ici. Clé = texte français EXACT tel qu'écrit dans `t("…")`.
 * Chaque fichier ne contient que des paires { "français": "English" }.
 */
import { COMMUN } from "./commun";
import { CRM } from "./crm";
import { APPLICATION } from "./application";
import { VENTES } from "./ventes";
import { COLLABORATION } from "./collaboration";
import { PARAMETRES } from "./parametres";
import { PHRASES } from "./phrases";
import { IMPORT_DONNEES } from "./import-donnees";
import { STATUTS } from "./statuts";
import { MENU } from "./menu";
import { MESSAGES } from "./messages";
import { VITRINE } from "./vitrine";
import { VITRINE_MODULES } from "./vitrine-modules";
import { FORMULAIRES } from "./formulaires";
import { STOCK } from "./stock";
import { INDICATEURS } from "./indicateurs";
import { BIENVENUE_ETIQUETTES } from "./bienvenue-etiquettes";
import { AVOIRS } from "./avoirs";
import { COMPTABILITE } from "./comptabilite";
import { ANALYTIQUE } from "./analytique";
import { RH } from "./rh";
import { BOUTIQUE_STOCK } from "./boutique-stock";
import { BOUTIQUE_CONNEXION } from "./boutique-connexion";
import { PRODUITS_IMAGES } from "./produits-images";
import { PROSPECTS } from "./prospects";
import { PROSPECTS_AUTO } from "./prospects-auto";
import { PAIEMENT_COMPTE } from "./paiement-compte";
import { DEVIS_MODIFICATION } from "./devis-modification";
import { MISSIONS } from "./missions";
import { TRANSFERTS } from "./transferts";
import { DEMANDE_COLLABORATEUR } from "./demande-collaborateur";
import { PROSPECTS_TRANSFERT } from "./prospects-transfert";
import { SUPPRESSION_FICHE } from "./suppression-fiche";

export const CATALOGUE_EN: Record<string, string> = {
  ...COMMUN,
  ...CRM,
  ...APPLICATION,
  ...VENTES,
  ...COLLABORATION,
  ...PARAMETRES,
  ...PHRASES,
  ...IMPORT_DONNEES,
  ...STATUTS,
  ...MENU,
  ...MESSAGES,
  ...VITRINE,
  ...VITRINE_MODULES,
  ...FORMULAIRES,
  ...STOCK,
  ...INDICATEURS,
  ...BIENVENUE_ETIQUETTES,
  ...AVOIRS,
  ...COMPTABILITE,
  ...ANALYTIQUE,
  ...RH,
  ...BOUTIQUE_STOCK,
  ...BOUTIQUE_CONNEXION,
  ...PRODUITS_IMAGES,
  ...PROSPECTS,
  ...PROSPECTS_AUTO,
  ...PAIEMENT_COMPTE,
  ...DEVIS_MODIFICATION,
  ...MISSIONS,
  ...TRANSFERTS,
  ...DEMANDE_COLLABORATEUR,
  ...PROSPECTS_TRANSFERT,
  ...SUPPRESSION_FICHE,
};
