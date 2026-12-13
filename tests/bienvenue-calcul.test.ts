import { createHmac } from "node:crypto";
import { describe, expect, test } from "vitest";
import { deciderBienvenue, lireDelaisBienvenue, type LeadBienvenue } from "@/lib/crm/bienvenue";
import { calculerMarge, valeurSurMarge } from "@/lib/indicateurs/calcul";
import { nettoyerNomEtiquette, couleurValide } from "@/lib/contacts/etiquettes";
import { signatureResendValide, tauxPourcent, typeEvenementEmail } from "@/lib/email/suivi-resend";

const creeLe = new Date("2026-12-01T09:00:00+01:00");
const base: LeadBienvenue = { statut: "NOUVEAU", convertiLe: null, email: "a@b.test", creeLe, consentementMarketingLe: creeLe, marketingDesinscritLe: null, bienvenueEtape: 0, bienvenueArreteeLe: null, derniereRelanceLe: null };
const delais = [0, 2, 4, 7, 10];
const jour = (iso: string) => new Date(`${iso}T10:00:00+01:00`);

describe("Séquence de bienvenue — règles pures", () => {
  test("délais : 1 à 5 entiers croissants, de 0 à 60", () => {
    expect(lireDelaisBienvenue("0, 2, 4, 7, 10")).toEqual([0, 2, 4, 7, 10]);
    expect(lireDelaisBienvenue("0")).toEqual([0]);
    expect(lireDelaisBienvenue("2, 2")).toBeNull();
    expect(lireDelaisBienvenue("4, 2")).toBeNull();
    expect(lireDelaisBienvenue("0,1,2,3,4,5")).toBeNull();
    expect(lireDelaisBienvenue("61")).toBeNull();
    expect(lireDelaisBienvenue("a")).toBeNull();
    expect(lireDelaisBienvenue("")).toBeNull();
  });

  test("le jour même : le premier e-mail est dû ; l'étape suivante attend J+2", () => {
    expect(deciderBienvenue(base, delais, jour("2026-12-01")).action).toBe("ENVOYER");
    const apres = { ...base, bienvenueEtape: 1 };
    expect(deciderBienvenue(apres, delais, jour("2026-12-02"))).toMatchObject({ action: "ATTENDRE", jour: "2026-12-03" });
    expect(deciderBienvenue(apres, delais, jour("2026-12-03")).action).toBe("ENVOYER");
  });

  test("jamais sans accord, sans adresse, désinscrit, arrêté, qualifié, disqualifié ou client", () => {
    const j = jour("2026-12-01");
    expect(deciderBienvenue({ ...base, consentementMarketingLe: null }, delais, j).action).toBe("SANS_ACCORD");
    expect(deciderBienvenue({ ...base, email: null }, delais, j).action).toBe("SANS_EMAIL");
    expect(deciderBienvenue({ ...base, marketingDesinscritLe: j }, delais, j).action).toBe("ARRETEE");
    expect(deciderBienvenue({ ...base, bienvenueArreteeLe: j }, delais, j).action).toBe("ARRETEE");
    expect(deciderBienvenue({ ...base, statut: "QUALIFIE" }, delais, j).action).toBe("NON_CONCERNE");
    expect(deciderBienvenue({ ...base, statut: "DISQUALIFIE" }, delais, j).action).toBe("NON_CONCERNE");
    expect(deciderBienvenue({ ...base, convertiLe: j }, delais, j).action).toBe("NON_CONCERNE");
    expect(deciderBienvenue({ ...base, bienvenueEtape: 5 }, delais, j).action).toBe("TERMINEE");
  });

  test("un envoi dû depuis plus de 5 jours est périmé ; une relance manuelle récente retarde l'envoi", () => {
    expect(deciderBienvenue(base, delais, jour("2026-12-10")).action).toBe("PERIMEE");
    expect(deciderBienvenue(base, delais, jour("2026-12-05")).action).toBe("ENVOYER");
    const relance = { ...base, derniereRelanceLe: jour("2026-12-01") };
    expect(deciderBienvenue(relance, delais, jour("2026-12-01"))).toMatchObject({ action: "ATTENDRE", jour: "2026-12-03" });
  });
});

describe("Marge brute", () => {
  test("seules les lignes dont le coût est connu comptent ; la couverture le dit", () => {
    expect(calculerMarge({ caLignes: 1_000_000, caAvecCout: 600_000, cout: 420_000 })).toEqual({ tauxMarge: 30, marge: 180_000, couverture: 60 });
    expect(calculerMarge({ caLignes: 500_000, caAvecCout: 0, cout: 0 })).toEqual({ tauxMarge: null, marge: 0, couverture: 0 });
    expect(calculerMarge({ caLignes: 0, caAvecCout: 0, cout: 0 }).tauxMarge).toBeNull();
  });
  test("valeur d'un client sur la marge", () => {
    expect(valeurSurMarge(100_000, 30)).toBe(30_000);
    expect(valeurSurMarge(null, 30)).toBeNull();
    expect(valeurSurMarge(100_000, null)).toBeNull();
  });
});

describe("Étiquettes — règles pures", () => {
  test("nom nettoyé, couleur inconnue ramenée au bleu", () => {
    expect(nettoyerNomEtiquette("  VIP   client ")).toBe("VIP client");
    expect(nettoyerNomEtiquette("")).toBeNull();
    expect(nettoyerNomEtiquette("x".repeat(31))).toBeNull();
    expect(couleurValide("ROUGE")).toBe("ROUGE");
    expect(couleurValide("<script>")).toBe("BLEU");
  });
});

describe("Webhook Resend — signature et événements", () => {
  const secret = `whsec_${Buffer.from("secret-de-test-0123456789").toString("base64")}`;
  const corps = JSON.stringify({ type: "email.opened", data: { email_id: "abc" } });
  const maintenant = new Date("2026-12-14T10:00:00Z");
  const horodatage = String(Math.floor(maintenant.getTime() / 1000));
  const signer = (id: string, ts: string, c: string) => `v1,${createHmac("sha256", Buffer.from("secret-de-test-0123456789")).update(`${id}.${ts}.${c}`).digest("base64")}`;

  test("une signature correcte est acceptée, y compris parmi plusieurs", () => {
    const sig = signer("msg_1", horodatage, corps);
    expect(signatureResendValide({ secret, id: "msg_1", horodatage, signatures: sig, corps, maintenant })).toBe(true);
    expect(signatureResendValide({ secret, id: "msg_1", horodatage, signatures: `v1,AAAA ${sig}`, corps, maintenant })).toBe(true);
  });
  test("corps modifié, mauvais identifiant, secret vide, en-têtes absents ou horodatage périmé : refus", () => {
    const sig = signer("msg_1", horodatage, corps);
    expect(signatureResendValide({ secret, id: "msg_1", horodatage, signatures: sig, corps: corps + " ", maintenant })).toBe(false);
    expect(signatureResendValide({ secret, id: "msg_2", horodatage, signatures: sig, corps, maintenant })).toBe(false);
    expect(signatureResendValide({ secret: "", id: "msg_1", horodatage, signatures: sig, corps, maintenant })).toBe(false);
    expect(signatureResendValide({ secret, id: null, horodatage, signatures: sig, corps, maintenant })).toBe(false);
    const vieux = String(Math.floor(maintenant.getTime() / 1000) - 3600);
    expect(signatureResendValide({ secret, id: "msg_1", horodatage: vieux, signatures: signer("msg_1", vieux, corps), corps, maintenant })).toBe(false);
  });
  test("types d'événements et taux", () => {
    expect(typeEvenementEmail("email.opened")).toBe("OUVERT");
    expect(typeEvenementEmail("email.clicked")).toBe("CLIC");
    expect(typeEvenementEmail("email.bounced")).toBe("REBOND");
    expect(typeEvenementEmail("email.complained")).toBe("PLAINTE");
    expect(typeEvenementEmail("email.delivered")).toBeNull();
    expect(tauxPourcent(1, 3)).toBe(33.3);
    expect(tauxPourcent(1, 0)).toBe(0);
  });
});
