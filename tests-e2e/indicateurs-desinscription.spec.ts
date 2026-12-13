import { test, expect } from "@playwright/test";
import { Client } from "pg";
import { MOT_DE_PASSE, supprimerEntrepriseDeTest } from "./aide-equipe";

// Indicateurs commerciaux et désinscription (2026-12-13) : la page des indicateurs (saisie des deux chiffres, navigation de mois) et la page publique
// « Se désinscrire » (un lien ouvert ne désinscrit rien, il faut confirmer ; on peut se réabonner ; un lien invalide est refusé).
const CAPTURES = process.env.CAPTURES ?? "";
let nomEntreprise = "";

test.afterAll(async () => {
  test.setTimeout(240_000); // le nettoyage parcourt toutes les tables : plus long que les 60 s par défaut sous la latence Neon
  if (nomEntreprise) await supprimerEntrepriseDeTest(nomEntreprise);
});

test("indicateurs commerciaux et page publique de désinscription", async ({ page }) => {
  test.setTimeout(400_000);
  const suffixe = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  nomEntreprise = `TEST indicateurs ${suffixe}`;
  const email = `indic-${suffixe}@vertexone.test`;

  await page.goto("/inscription");
  await page.fill("#nomEntreprise", nomEntreprise);
  await page.getByRole("radio", { name: "Agence" }).click();
  await page.fill("#nomComplet", "Alice Admin");
  await page.fill("#email", email);
  await page.fill("#motDePasse", MOT_DE_PASSE);
  await page.click('button[type="submit"]');
  await page.waitForURL("/app", { timeout: 90_000 });

  // Des données réelles pour que la page ait quelque chose à montrer : 2 clients facturés ce mois-ci (20 000 + 30 000 FCFA), l'un déjà client le mois dernier, 3 leads.
  {
    const k = new Client({ connectionString: process.env.DATABASE_URL_MIGRATIONS });
    await k.connect();
    try {
      const u = (await k.query("select id, entreprise_id from utilisateur where email = $1", [email])).rows[0];
      for (const [n, nom] of [["1", "Cliente Awa"], ["2", "Client Paul"]]) {
        await k.query("insert into contact (id, entreprise_id, nom, telephone, assigne_a_id) values ($1, $2, $3, $4, $5)", [`cs-${n}-${suffixe}`, u.entreprise_id, nom, `+23760000010${n}`, u.id]);
      }
      const facture = (n: string, contact: string, ht: number, quand: string) =>
        k.query(`insert into facture (id, entreprise_id, numero, contact_id, assigne_a_id, montant_ht, montant_tva, montant_ttc, date_emission, date_echeance) values ($1, $2, $3, $4, $5, $6, 0, $6, ${quand}, now() + interval '30 days')`, [`fs-${n}-${suffixe}`, u.entreprise_id, `E2E-${n}-${suffixe}`, `cs-${contact}-${suffixe}`, u.id, ht]);
      await facture("1", "1", 20_000, "now()");
      await facture("2", "2", 30_000, "now()");
      await facture("0", "1", 10_000, "date_trunc('month', now()) - interval '10 days'");
      for (const n of ["1", "2", "3"]) await k.query("insert into lead (id, entreprise_id, nom, telephone, assigne_a_id) values ($1, $2, $3, $4, $5)", [`ls-${n}-${suffixe}`, u.entreprise_id, `Lead ${n}`, `69000000${n}`, u.id]);
    } finally {
      await k.end();
    }
  }

  // 1. La page des indicateurs : titre, sections, saisie des deux chiffres, navigation de mois.
  await page.goto("/app/indicateurs");
  await expect(page.getByRole("heading", { name: "Indicateurs commerciaux" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("L'entonnoir du mois")).toBeVisible();
  await expect(page.getByText("Les ventes", { exact: true })).toBeVisible();
  await expect(page.getByText("La rentabilité", { exact: true })).toBeVisible();
  await expect(page.getByText(/Aucun lead ni facture ce mois-ci/)).toHaveCount(0);
  await expect(page.getByText(/50[\s  ]000 FCFA/).first()).toBeVisible(); // chiffre d'affaires du mois (20 000 + 30 000)
  await expect(page.getByText(/25[\s  ]000 FCFA/u).first()).toBeVisible(); // panier moyen (50 000 ÷ 2 commandes)

  await page.getByLabel("Visiteurs ou messages reçus").fill("1 000");
  await page.getByLabel("Dépenses de publicité (FCFA)").fill("50000");
  await page.getByRole("button", { name: "Enregistrer ces chiffres" }).click();
  await expect(page.getByText("Chiffres enregistrés.")).toBeVisible({ timeout: 60_000 });
  await page.reload();
  await expect(page.getByLabel("Visiteurs ou messages reçus")).toHaveValue("1000");
  await expect(page.getByLabel("Dépenses de publicité (FCFA)")).toHaveValue("50000");
  if (CAPTURES) await page.screenshot({ path: `${CAPTURES}/indicateurs.png`, fullPage: true });

  // Le simulateur « Et si… ? » : avec 1 000 visiteurs et 2 nouveaux clients, passer la conversion à 1,6 % donne 16 clients.
  await expect(page.getByLabel("Taux de conversion").last()).toBeVisible();
  await page.getByLabel("Taux de conversion").last().fill("1.6");
  await expect(page.getByText(/400[\s  ]000 FCFA/).first()).toBeVisible(); // 16 clients × 25 000 FCFA
  await page.getByRole("button", { name: "Revenir aux chiffres du mois" }).click();
  await expect(page.getByRole("button", { name: "Revenir aux chiffres du mois" })).toBeDisabled();

  // 1 bis. Le graphique, l'entonnoir et les cartes sont interactifs.
  const pressee = (nom: string) => page.getByRole("button", { name: nom, exact: true });
  await expect(page.getByText("Cliquez sur un mois pour l'ouvrir.")).toBeVisible();
  await expect(pressee("Chiffre d'affaires")).toHaveAttribute("aria-pressed", "true");
  await pressee("Nouveaux clients").first().click();
  await expect(pressee("Nouveaux clients").first()).toHaveAttribute("aria-pressed", "true");
  await expect(pressee("Chiffre d'affaires")).toHaveAttribute("aria-pressed", "false");
  const carte = page.getByRole("button", { name: "Comprendre : Panier moyen" });
  await carte.click();
  await expect(carte).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText("Chiffre d'affaires ÷ nombre de commandes.")).toBeVisible();
  await carte.click();
  await expect(page.getByText("Chiffre d'affaires ÷ nombre de commandes.")).toHaveCount(0);
  await page.getByRole("button", { name: /^Leads créés\s+\d+$/ }).click();
  await expect(page.getByText(/Améliorez l'offre gratuite et le formulaire d'inscription/)).toBeVisible();

  // Une saisie invalide est refusée avec un message clair.
  await page.getByLabel("Visiteurs ou messages reçus").fill("beaucoup");
  await page.getByRole("button", { name: "Enregistrer ces chiffres" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "nombre entier positif" })).toBeVisible();

  // Le mois précédent : la page se recharge, et un mois futur n'est pas atteignable.
  await page.getByRole("link", { name: "Mois précédent" }).click();
  await expect(page).toHaveURL(/mois=\d{4}-\d{2}/);
  await expect(page.getByRole("heading", { name: "Indicateurs commerciaux" })).toBeVisible();
  await page.goto("/app/indicateurs?mois=2999-01"); // futur : ramené au mois courant
  await expect(page.getByRole("link", { name: "Mois suivant" })).toHaveCount(0);

  // 2. Page publique de désinscription. Un lien invalide est refusé.
  const anonyme = await page.context().browser()!.newContext({ baseURL: "http://localhost:3000" });
  const pub = await anonyme.newPage();
  await pub.goto("/desinscription/pas-un-vrai-jeton");
  await expect(pub.getByText("Ce lien de désinscription n'est pas valide.")).toBeVisible({ timeout: 60_000 });

  // Un contact et son lien (créés en base : le jeton est l'unique secret, la page n'a besoin d'aucune session).
  const jeton = `Z${Math.random().toString(36).slice(2).padEnd(31, "q")}`.slice(0, 32).replace(/[^A-Za-z0-9]/g, "a");
  const c = new Client({ connectionString: process.env.DATABASE_URL_MIGRATIONS });
  await c.connect();
  let contactId = "";
  try {
    const u = (await c.query("select id, entreprise_id from utilisateur where email = $1", [email])).rows[0];
    contactId = `ct-${suffixe}`;
    await c.query("insert into contact (id, entreprise_id, nom, telephone, assigne_a_id) values ($1, $2, 'Client Désinscrit', '+237600000555', $3)", [contactId, u.entreprise_id, u.id]);
    await c.query("insert into lien_desinscription (id, entreprise_id, jeton, contact_id) values ($1, $2, $3, $4)", [`ld-${suffixe}`, u.entreprise_id, jeton, contactId]);
  } finally {
    await c.end();
  }
  const lire = async () => {
    const k = new Client({ connectionString: process.env.DATABASE_URL_MIGRATIONS });
    await k.connect();
    try {
      return (await k.query("select marketing_desinscrit_le from contact where id = $1", [contactId])).rows[0].marketing_desinscrit_le as Date | null;
    } finally {
      await k.end();
    }
  };

  await pub.goto(`/desinscription/${jeton}`);
  await expect(pub.getByRole("heading", { name: "Se désinscrire" }).or(pub.getByText("Se désinscrire").first())).toBeVisible({ timeout: 60_000 });
  await expect(pub.getByText(new RegExp(`messages marketing de ${nomEntreprise}`))).toBeVisible();
  expect(await lire()).toBeNull(); // ouvrir le lien ne désinscrit rien
  if (CAPTURES) await pub.screenshot({ path: `${CAPTURES}/desinscription-confirmer.png` });

  await pub.getByRole("button", { name: "Me désinscrire" }).click();
  await expect(pub.getByText("Vous êtes désinscrit(e)")).toBeVisible({ timeout: 60_000 });
  expect(await lire()).not.toBeNull();
  if (CAPTURES) await pub.screenshot({ path: `${CAPTURES}/desinscription-faite.png` });

  await pub.getByRole("button", { name: "Me réabonner" }).click();
  await expect(pub.getByRole("button", { name: "Me désinscrire" })).toBeVisible({ timeout: 60_000 });
  expect(await lire()).toBeNull();
  await anonyme.close();

  // 3. Sur la fiche du contact, l'équipe voit l'état et peut marquer « STOP » à la main.
  await page.goto(`/app/contacts/${contactId}`);
  await expect(page.getByText("Reçoit les messages marketing (campagnes).")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Marquer comme désinscrit (STOP)" }).click();
  await expect(page.getByText(/Désinscrit des messages marketing depuis le/)).toBeVisible({ timeout: 60_000 });
  if (CAPTURES) await page.screenshot({ path: `${CAPTURES}/contact-desinscrit.png`, fullPage: true });
  await page.getByRole("button", { name: "Lever la désinscription" }).click();
  await expect(page.getByText("Reçoit les messages marketing (campagnes).")).toBeVisible({ timeout: 60_000 });
});
