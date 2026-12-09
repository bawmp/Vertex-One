import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { MOT_DE_PASSE, supprimerEntrepriseDeTest } from "./aide-equipe";

// Liste des produits à imprimer (2026-12-09) : le tableau, le choix des colonnes, l'aspect à l'impression (sans menu ni boutons).
const CAPTURES = process.env.CAPTURES ?? "test-results";
let nomEntreprise = "";

test.afterAll(async () => {
  if (nomEntreprise) await supprimerEntrepriseDeTest(nomEntreprise);
});

test("imprimer la liste des produits", async ({ page }) => {
  test.setTimeout(400_000);
  const suffixe = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  nomEntreprise = `TEST impression ${suffixe}`;

  await page.goto("/inscription");
  await page.fill("#nomEntreprise", nomEntreprise);
  await page.getByRole("radio", { name: "Agence" }).click();
  await page.fill("#nomComplet", "Alice Admin");
  await page.fill("#email", `impression-${suffixe}@vertexone.test`);
  await page.fill("#motDePasse", MOT_DE_PASSE);
  await page.click('button[type="submit"]');
  await page.waitForURL("/app", { timeout: 90_000 });

  // Sans produit : pas de bouton sur la liste.
  await page.goto("/app/produits");
  await expect(page.getByRole("button", { name: "Imprimer la liste" })).toHaveCount(0);

  for (const [nom, prixVente, prixAchat, description] of [
    ["Savon noir", "1500", "900", "Pain de 250 g"],
    ["Balai", "2500", "1200", ""],
  ] as const) {
    await page.getByRole("button", { name: "Nouveau produit" }).click();
    await page.fill("#nom", nom);
    await page.fill("#prixVente", prixVente);
    await page.fill("#prixAchat", prixAchat);
    if (description) await page.fill("#description", description);
    await page.getByRole("button", { name: "Créer", exact: true }).click();
    await page.waitForURL("/app/produits", { timeout: 90_000 });
    await expect(page.getByText(nom, { exact: true }).first()).toBeVisible({ timeout: 60_000 });
  }

  // Le bouton de la liste ouvre la page imprimable : triée par nom, descriptions seules par défaut.
  await page.getByRole("button", { name: "Imprimer la liste" }).click();
  await page.waitForURL("**/app/produits/imprimer", { timeout: 60_000 });
  await expect(page.getByText("Liste des produits")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("2 produits.")).toBeVisible();
  const lignes = page.locator("tbody tr");
  await expect(lignes).toHaveCount(2);
  await expect(lignes.nth(0)).toContainText("Balai");
  await expect(lignes.nth(1)).toContainText("Savon noir");
  await expect(lignes.nth(1)).toContainText("Pain de 250 g");
  await expect(lignes.nth(1)).toContainText("1 500");
  await expect(page.getByRole("columnheader", { name: "Prix d'achat" })).toHaveCount(0);

  // Choix des colonnes : le tableau change aussitôt, sans rechargement (le prix d'achat apparaît, les descriptions disparaissent).
  await page.getByLabel("Descriptions").uncheck();
  await page.getByLabel("Prix d'achat").check();
  await expect(page.getByRole("columnheader", { name: "Prix d'achat" })).toBeVisible();
  await expect(page.getByText("Pain de 250 g")).toHaveCount(0);
  await expect(page.locator("tbody tr").nth(1)).toContainText("900");

  // Exports : le PDF et le fichier Excel reprennent exactement les colonnes cochées.
  const [pdf] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Télécharger en PDF" }).click()]);
  expect(pdf.suggestedFilename()).toMatch(/^vertexone-produits-\d{4}-\d{2}-\d{2}\.pdf$/);
  await pdf.saveAs(`${CAPTURES}/liste-produits.pdf`);
  const octetsPdf = readFileSync((await pdf.path())!);
  expect(octetsPdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(octetsPdf.length).toBeGreaterThan(1500);
  const [csv] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Télécharger pour Excel" }).click()]);
  expect(csv.suggestedFilename()).toMatch(/\.csv$/);
  const texte = readFileSync((await csv.path())!, "utf8");
  expect(texte).toContain("Produit;Prix d'achat;Prix de vente");
  expect(texte).toContain("Balai;1200;2500");
  expect(texte).toContain("Savon noir;900;1500");
  expect(texte).not.toContain("Pain de 250 g");

  // Sans session, l'export n'est jamais servi : le proxy renvoie vers la connexion.
  const anonyme = await page.context().browser()!.newContext({ baseURL: "http://localhost:3000" });
  expect((await anonyme.request.get("/app/produits/imprimer/export?format=pdf", { maxRedirects: 0 })).status()).toBe(307);
  await anonyme.close();

  // À l'impression : plus de menu, de bouton ni de formulaire ; le tableau reste.
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "Imprimer la liste" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Télécharger en PDF" })).toBeHidden();
  await expect(page.locator("nav").first()).toBeHidden();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page.screenshot({ path: `${CAPTURES}/liste-produits-impression.png`, fullPage: true });
  await page.emulateMedia({ media: "screen" });
  await page.screenshot({ path: `${CAPTURES}/liste-produits-ecran.png`, fullPage: true });
});
